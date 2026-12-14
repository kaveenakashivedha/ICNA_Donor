import logging

from django.db import transaction
from django.utils import timezone

from payment.gateways import GatewayError, get_gateway
from payment.gateways.base import DisputeUpdate, PaymentUpdate
from payment.models import Gateway, PaymentDispute, PaymentIntent, PaymentOutboxEvent, WebhookEvent

logger = logging.getLogger(__name__)
Status = PaymentIntent.Status


def start_checkout(*, donor, amount, designation, gateway=Gateway.STRIPE):
    """Save the payment first, so whatever happens at the gateway can be traced to it."""
    payment = PaymentIntent.objects.create(
        donor_id=donor.id,
        donor_name=donor.full_name,
        donor_email=donor.email,
        gateway=gateway,
        amount=amount,
        metadata=designation,
    )
    try:
        checkout = get_gateway(gateway).create_checkout(payment)
    except GatewayError:
        PaymentIntent.objects.filter(id=payment.id).update(status=Status.FAILED)
        raise
    payment.provider_session_id = checkout.session_id
    payment.save(update_fields=["provider_session_id", "updated_at"])
    return payment, checkout.url


def refresh_payment(payment):
    """Check a waiting payment with its gateway, and apply the answer."""
    if payment.status == Status.PENDING and payment.provider_session_id:
        update = get_gateway(payment.gateway).fetch_update(payment)
        if update:
            apply_payment_update(payment.gateway, update)
            payment.refresh_from_db()
    return payment


@transaction.atomic(using="payment")
def apply_payment_update(gateway, update):
    """
    Record the outcome of a payment. Safe to repeat: webhooks, the thank-you page
    and the scheduled check can all report the same payment.
    """
    payment = PaymentIntent.objects.select_for_update().get(id=update.payment_id, gateway=gateway)

    if update.status != Status.SUCCEEDED:
        if payment.status == Status.PENDING:
            payment.status = update.status
            payment.save(update_fields=["status", "updated_at"])
        return

    if payment.confirmed_at:
        return  # Already recorded
    if (update.amount, (update.currency or "").lower()) != (payment.amount, payment.currency):
        raise ValueError(
            f"Payment {payment.id} expected {payment.amount} {payment.currency}, "
            f"gateway reported {update.amount} {update.currency}"
        )
    payment.status = Status.SUCCEEDED
    payment.provider_payment_id = update.provider_payment_id
    payment.confirmed_at = timezone.now()
    payment.save()

    PaymentOutboxEvent.record(
        "PaymentSucceeded",
        {
            "payment_id": payment.id,
            "donor_id": payment.donor_id,
            "donor_name": payment.donor_name,
            "donor_email": payment.donor_email,
            "amount_cents": payment.amount,
            "currency": payment.currency,
            "paid_at": payment.confirmed_at,
            "designation": payment.metadata,
        },
        payment.id,
    )
    transaction.on_commit(_deliver_soon, using="payment", robust=True)


def _deliver_soon():
    # If the queue is down this is only logged: the scheduled task delivers the event later
    from tasks.payment_tasks import deliver_payment_events

    deliver_payment_events.delay()


def apply_dispute_update(gateway, update):
    payment = PaymentIntent.objects.filter(
        gateway=gateway, provider_payment_id=update.provider_payment_id
    ).first()
    if not payment:
        logger.warning("Dispute %s is for a payment DRP does not know", update.provider_dispute_id)
        return
    PaymentDispute.objects.update_or_create(
        provider_dispute_id=update.provider_dispute_id,
        defaults={
            "payment_intent": payment,
            "amount": update.amount,
            "reason": update.reason,
            "status": update.status,
            "evidence_due_by": update.evidence_due_by,
        },
    )


def process_webhook(gateway, message):
    """Handle a verified gateway message once. Raises if it should be sent again."""
    key = {"gateway": gateway, "event_id": message.event_id}
    WebhookEvent.objects.get_or_create(**key, defaults={"event_type": message.event_type})
    try:
        with transaction.atomic(using="payment"):
            event = WebhookEvent.objects.select_for_update().get(**key)
            if event.status in (WebhookEvent.Status.PROCESSED, WebhookEvent.Status.IGNORED):
                return
            if isinstance(message.update, PaymentUpdate):
                apply_payment_update(gateway, message.update)
            elif isinstance(message.update, DisputeUpdate):
                apply_dispute_update(gateway, message.update)
            event.status = WebhookEvent.Status.PROCESSED if message.update else WebhookEvent.Status.IGNORED
            event.processed_at = timezone.now()
            event.last_error = ""
            event.save()
    except Exception as exc:
        WebhookEvent.objects.filter(**key).update(status=WebhookEvent.Status.FAILED, last_error=str(exc)[:2000])
        raise
