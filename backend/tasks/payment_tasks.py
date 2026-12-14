import logging
from datetime import timedelta

from celery import shared_task
from django.db.models import Q
from django.utils import timezone

from drp.outbox import deliver_events

logger = logging.getLogger(__name__)


@shared_task
def deliver_payment_events():
    """Tell the Donation service about completed payments, refunds and disputes."""
    from donation.services import record_online_donation, record_payment_change
    from payment.models import PaymentOutboxEvent
    from payment.services import current_state

    def payment_changed(event):
        record_payment_change(current_state(event["payment_id"]))

    deliver_events(PaymentOutboxEvent, {
        "PaymentSucceeded": record_online_donation,
        "RefundCompleted": payment_changed,
        "RefundFailed": payment_changed,
        "DisputeUpdated": payment_changed,
    })


@shared_task
def check_pending_payments():
    """Ask the gateway about payments whose webhook never arrived."""
    from payment.models import PaymentIntent
    from payment.services import refresh_payment

    now = timezone.now()
    waiting = PaymentIntent.objects.filter(
        status=PaymentIntent.Status.PENDING,
        created_at__range=(now - timedelta(days=14), now - timedelta(minutes=10)),  # PayPal can review one for days
    ).exclude(provider_session_id="")
    for payment in waiting:
        try:
            refresh_payment(payment)
        except Exception:
            logger.exception("Could not check payment %s", payment.id)


@shared_task
def check_recurring_giving():
    """Find recurring payments and changes whose webhook never arrived."""
    from payment.models import RecurringSchedule
    from payment.recurring import LIVE, refresh_schedule

    now = timezone.now()
    due = RecurringSchedule.objects.filter(
        Q(status__in=LIVE, next_payment_date__lte=timezone.localdate())
        | Q(status__in=LIVE, updated_at__lt=now - timedelta(days=1))
        # Checkouts expire after a day
        | Q(status=RecurringSchedule.Status.PENDING, created_at__range=(now - timedelta(days=3), now - timedelta(minutes=10)))
    )
    for schedule_id in due.values_list("id", flat=True):
        try:
            refresh_schedule(schedule_id)
        except Exception:
            logger.exception("Could not check recurring gift %s", schedule_id)


@shared_task
def check_pending_refunds():
    """Finish refunds the gateway did not answer, or has not completed yet."""
    from payment.gateways import get_gateway
    from payment.models import PaymentRefund
    from payment.refunds import apply_refund_update, send_refund

    now = timezone.now()
    pending = PaymentRefund.objects.filter(
        status=PaymentRefund.Status.PENDING, created_at__lt=now - timedelta(minutes=2)
    ).select_related("payment_intent")
    for refund in pending:
        gateway = refund.payment_intent.gateway
        try:
            if refund.provider_refund_id:
                apply_refund_update(gateway, get_gateway(gateway).fetch_refund(refund))
            elif refund.created_at > now - timedelta(hours=20):
                send_refund(refund)  # Safe: the gateway remembers the key for a day
        except Exception:
            logger.exception("Could not check refund %s", refund.id)


@shared_task
def compare_with_gateway(run_id=None):
    """Compare DRP with each gateway's ledger. Finance can also start this from the Reconciliation page."""
    from payment.gateways import configured_gateways
    from payment.models import ReconciliationRun
    from payment.reconciliation import open_run, run

    if run_id:
        run(ReconciliationRun.objects.get(id=run_id))
        return
    for name in configured_gateways():
        reconciliation = open_run(name)
        if reconciliation:
            run(reconciliation)
