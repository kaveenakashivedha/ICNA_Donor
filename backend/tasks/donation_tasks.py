from celery import shared_task
import logging

logger = logging.getLogger(__name__)


@shared_task(bind=True, max_retries=5, default_retry_delay=120)
def sync_donation_to_salesforce(self, donation_id: str):
    """
    Write DRP donation to Salesforce Opportunity.
    Uses DRP external ID for idempotency — retries are safe.
    """
    try:
        from donation.salesforce import upsert_opportunity
        upsert_opportunity(donation_id=donation_id)
        logger.info("Salesforce Opportunity synced for donation=%s", donation_id)
    except Exception as exc:
        logger.error("Salesforce sync failed for donation=%s: %s", donation_id, exc)
        raise self.retry(exc=exc)


@shared_task
def deliver_donation_events():
    """Write the emails for what happened to donations and receipts."""
    from donation.models import DonationOutboxEvent
    from donation.notices import HANDLERS
    from drp.outbox import deliver_events

    while deliver_events(DonationOutboxEvent, HANDLERS) == 100:
        pass  # A yearly run can leave thousands


@shared_task
def run_receipt_batch(batch_id):
    from donation.models import ReceiptBatch
    from donation.receipts import run_batch

    run_batch(ReceiptBatch.objects.get(id=batch_id))


@shared_task
def finish_receipts():
    """Complete receipts whose PDF could not be stored, and yearly runs that stopped."""
    from donation.receipts import finish_waiting

    finish_waiting()


@shared_task(bind=True, max_retries=5, default_retry_delay=300)
def reconcile_missing_salesforce_records(self):
    """Scheduled: find donations missing SF Opportunity and retry sync."""
    from donation.models import Donation
    from django.utils import timezone
    from datetime import timedelta

    stale = Donation.objects.filter(
        sf_opportunity_id="",
        sf_sync_status__in=[Donation.SyncStatus.PENDING, Donation.SyncStatus.FAILED],
        status=Donation.Status.CONFIRMED,
        created_at__lt=timezone.now() - timedelta(minutes=10),
    )
    for donation in stale:
        sync_donation_to_salesforce.delay(str(donation.id))
        logger.info("Queued reconciliation sync for donation=%s", donation.id)
