import logging

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from payment.gateways import GatewayError, get_gateway
from payment.models import Gateway, PaymentDispute, PaymentIntent, PaymentOutboxEvent, PaymentRefund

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


def refresh_payment_by_id(gateway, payment_id):
    payment = PaymentIntent.objects.filter(id=payment_id, gateway=gateway).first()
    if payment:
        return refresh_payment(payment)
    logger.warning("Payment %s is not known to DRP", payment_id)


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

    announce_payment(payment)


def announce_payment(payment):
    """Tell the Donation service that money arrived."""
    announce("PaymentSucceeded", payment, {
        "donor_id": payment.donor_id,
        "donor_name": payment.donor_name,
        "donor_email": payment.donor_email,
        "amount_cents": payment.amount,
        "currency": payment.currency,
        "paid_at": payment.confirmed_at,
        "designation": payment.metadata,
    })


def announce(event_type, payment, details=None):
    PaymentOutboxEvent.record(event_type, {"payment_id": payment.id, **(details or {})}, payment.id)
    transaction.on_commit(_deliver_soon, using="payment", robust=True)


def current_state(payment_id):
    """
    What the Donation service needs to know after a refund or dispute. Read when an
    event is handled, so events arriving late or out of order cannot undo newer ones.
    """
    payment = PaymentIntent.objects.get(id=payment_id)
    return {
        "payment_id": payment.id,
        "refunded_cents": payment.refunds.filter(status=PaymentRefund.Status.SUCCEEDED).aggregate(t=Sum("amount"))["t"] or 0,
        "disputed": payment.disputes.filter(status__in=PaymentDispute.MONEY_HELD).exists(),
    }


def _deliver_soon():
    # If the queue is down this is only logged: the scheduled task delivers the event later
    from tasks.payment_tasks import deliver_payment_events

    deliver_payment_events.delay()


@transaction.atomic(using="payment")
def apply_dispute_update(gateway, update):
    payment = PaymentIntent.objects.filter(
        gateway=gateway, provider_payment_id=update.provider_payment_id
    ).first()
    if not payment:
        logger.warning("Dispute %s is for a payment DRP does not know", update.provider_dispute_id)
        return
    before = PaymentDispute.objects.filter(provider_dispute_id=update.provider_dispute_id).first()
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
    if not before or before.status != update.status:
        announce("DisputeUpdated", payment)
