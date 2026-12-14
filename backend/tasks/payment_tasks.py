from celery import shared_task
import logging

logger = logging.getLogger(__name__)


@shared_task(bind=True, max_retries=5, default_retry_delay=60)
def process_payment_confirmed(self, payment_intent_id: str, donor_id: str, amount: int, currency: str, metadata: dict):
    """
    Triggered by Stripe webhook (checkout.session.completed).
    Creates donation record and fires DonationConfirmed event.
    """
    try:
        from donation.services import create_donation_from_payment
        create_donation_from_payment(
            payment_intent_id=payment_intent_id,
            donor_id=donor_id,
            amount=amount,
            currency=currency,
            metadata=metadata,
        )
        logger.info("Donation created for payment_intent=%s", payment_intent_id)
    except Exception as exc:
        logger.error("Failed to process payment confirmed: %s", exc)
        raise self.retry(exc=exc)


@shared_task(bind=True, max_retries=3)
def sync_refund_to_donation(self, payment_intent_id: str, refund_id: str, amount: int):
    """Update donation status after Stripe refund confirmed."""
    try:
        from donation.services import mark_donation_refunded
        mark_donation_refunded(payment_intent_id=payment_intent_id, refund_id=refund_id, amount=amount)
    except Exception as exc:
        raise self.retry(exc=exc)
