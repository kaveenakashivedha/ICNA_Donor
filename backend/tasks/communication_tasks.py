from celery import shared_task
import logging

logger = logging.getLogger(__name__)


@shared_task(bind=True, max_retries=3, default_retry_delay=60)
def send_donation_confirmation(self, donation_id: str):
    """Send donation confirmation email to donor."""
    try:
        from communication.email import send_templated_email
        from donation.models import Donation
        donation = Donation.objects.get(id=donation_id)
        send_templated_email(
            template_key="donation_confirmation",
            recipient=donation.donor_email,
            context={"donation": donation},
        )
    except Exception as exc:
        logger.error("Failed to send donation confirmation for %s: %s", donation_id, exc)
        raise self.retry(exc=exc)


@shared_task(bind=True, max_retries=3, default_retry_delay=60)
def send_receipt_notification(self, donation_id: str, receipt_url: str):
    """Notify donor that their tax receipt is ready."""
    try:
        from communication.email import send_templated_email
        from donation.models import Donation
        donation = Donation.objects.get(id=donation_id)
        send_templated_email(
            template_key="tax_receipt_issued",
            recipient=donation.donor_email,
            context={"donation": donation, "receipt_url": receipt_url},
        )
    except Exception as exc:
        raise self.retry(exc=exc)


@shared_task(bind=True, max_retries=3, default_retry_delay=120)
def retry_failed_messages(self):
    """Scheduled: re-queue messages in failed delivery state."""
    from communication.models import MessageQueue
    from django.utils import timezone
    from datetime import timedelta

    failed = MessageQueue.objects.filter(
        status="failed",
        attempt_count__lt=3,
        updated_at__lt=timezone.now() - timedelta(minutes=30),
    )
    for msg in failed:
        send_queued_message.delay(str(msg.id))


@shared_task(bind=True, max_retries=3)
def send_queued_message(self, message_id: str):
    from communication.email import deliver_queued_message
    try:
        deliver_queued_message(message_id=message_id)
    except Exception as exc:
        raise self.retry(exc=exc)
