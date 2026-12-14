import logging
from datetime import timedelta

from celery import shared_task
from django.utils import timezone

from drp.outbox import deliver_events

logger = logging.getLogger(__name__)


@shared_task
def deliver_payment_events():
    """Tell the Donation service about completed payments."""
    from donation.services import record_online_donation
    from payment.models import PaymentOutboxEvent

    deliver_events(PaymentOutboxEvent, {"PaymentSucceeded": record_online_donation})


@shared_task
def check_pending_payments():
    """Ask the gateway about payments whose webhook never arrived."""
    from payment.models import PaymentIntent
    from payment.services import refresh_payment

    now = timezone.now()
    waiting = PaymentIntent.objects.filter(
        status=PaymentIntent.Status.PENDING,
        created_at__range=(now - timedelta(days=3), now - timedelta(minutes=10)),
    ).exclude(provider_session_id="")
    for payment in waiting:
        try:
            refresh_payment(payment)
        except Exception:
            logger.exception("Could not check payment %s", payment.id)
