"""Refunds. Finance asks for one, the gateway returns the money, and the donation follows."""
import logging

from django.db import transaction
from django.db.models import Sum

from payment.gateways import GatewayError, GatewayRefused, get_gateway
from payment.models import PaymentDispute, PaymentIntent, PaymentRefund
from payment.services import announce

logger = logging.getLogger(__name__)
PAID = [PaymentIntent.Status.SUCCEEDED, PaymentIntent.Status.PARTIALLY_REFUNDED]


class RefundNotAllowed(Exception):
    pass


def money_held(payment):
    """The donor's bank already took the money back through a dispute."""
    return payment.disputes.filter(status__in=PaymentDispute.MONEY_HELD).exists()


def refundable(payment):
    """Cents that can still be refunded. Pending refunds already count."""
    if payment.status not in PAID or money_held(payment):
        return 0
    used = payment.refunds.exclude(status=PaymentRefund.Status.FAILED).aggregate(t=Sum("amount"))["t"] or 0
    return payment.amount - used


@transaction.atomic(using="payment")
def open_refund(*, payment_id, amount, reason, note, idempotency_key, authorized_by):
    """Check and save a refund before any money moves. Returns (refund, whether it is new)."""
    payment = PaymentIntent.objects.select_for_update().get(id=payment_id)
    existing = PaymentRefund.objects.filter(idempotency_key=idempotency_key).first()
    if existing:
        if (existing.payment_intent_id, existing.amount) != (payment.id, amount):
            raise RefundNotAllowed("This form was already used. Please open the payment again.")
        return existing, False
    if payment.donor_id == authorized_by.id:
        raise RefundNotAllowed("Another finance administrator must refund your own payment.")
    if money_held(payment):
        raise RefundNotAllowed("The donor's bank already took this payment back through a dispute.")
    left = refundable(payment)
    if amount > left:
        raise RefundNotAllowed(
            f"Only ${left / 100:,.2f} of this payment can still be refunded." if left
            else "This payment cannot be refunded."
        )
    return PaymentRefund.objects.create(
        payment_intent=payment, amount=amount, reason=reason, note=note,
        idempotency_key=idempotency_key, authorized_by_id=authorized_by.id,
    ), True


def send_refund(refund):
    """
    Ask the gateway to return the money. If it is unclear whether the request arrived,
    the refund stays pending and is sent again later with the same key.
    """
    gateway = refund.payment_intent.gateway
    try:
        update = get_gateway(gateway).create_refund(refund)
    except GatewayRefused as exc:
        PaymentRefund.objects.filter(id=refund.id, provider_refund_id=None).update(
            status=PaymentRefund.Status.FAILED, last_error=str(exc)[:500]
        )
    except GatewayError as exc:
        logger.warning("Refund %s is unconfirmed: %s", refund.id, exc)
        PaymentRefund.objects.filter(id=refund.id).update(last_error="Waiting for an answer from the payment service.")
    else:
        apply_refund_update(gateway, update)
    refund.refresh_from_db()
    return refund


@transaction.atomic(using="payment")
def apply_refund_update(gateway, update):
    """Record what the gateway says about a refund, including one made in its own dashboard. Safe to repeat."""
    payment = PaymentIntent.objects.select_for_update().filter(
        gateway=gateway, provider_payment_id=update.provider_payment_id
    ).first()
    if not payment:
        logger.warning("Refund %s is for a payment DRP does not know", update.provider_refund_id)
        return
    refund = payment.refunds.filter(provider_refund_id=update.provider_refund_id).first()
    if not refund and update.refund_id:
        refund = payment.refunds.filter(id=update.refund_id).first()
    if not refund:
        refund = PaymentRefund(
            payment_intent=payment, idempotency_key=f"{gateway}-{update.provider_refund_id}",
            note="Made directly at the payment service",
        )
    if refund.provider_refund_id and refund.status == update.status:
        return
    refund.provider_refund_id = update.provider_refund_id
    refund.amount = update.amount
    refund.status = update.status
    refund.last_error = update.error[:500]
    refund.save()

    done = payment.refunds.filter(status=PaymentRefund.Status.SUCCEEDED).aggregate(t=Sum("amount"))["t"] or 0
    status = PaymentIntent.Status.SUCCEEDED
    if done:
        status = PaymentIntent.Status.REFUNDED if done >= payment.amount else PaymentIntent.Status.PARTIALLY_REFUNDED
    if status != payment.status:
        payment.status = status
        payment.save(update_fields=["status", "updated_at"])
    if refund.status == PaymentRefund.Status.SUCCEEDED:
        announce("RefundCompleted", payment, {"refund_id": refund.id})
    elif refund.status == PaymentRefund.Status.FAILED:
        announce("RefundFailed", payment, {"refund_id": refund.id})
