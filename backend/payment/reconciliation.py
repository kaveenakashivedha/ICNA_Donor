"""
Compares DRP with the gateway's own ledger, so every payment, refund, dispute and
bank payout can be explained. It also picks up anything whose webhook never arrived.
"""
import logging
from datetime import timedelta

from django.db import IntegrityError, transaction
from django.db.models import Q, Sum
from django.utils import timezone

from payment.gateways import configured_gateways, get_gateway
from payment.models import (
    Gateway, PaymentIntent, PaymentRefund, Payout, ReconciliationEntry, ReconciliationRun,
)
from payment.refunds import apply_refund_update
from payment.services import apply_dispute_update

logger = logging.getLogger(__name__)
Match = ReconciliationEntry.Match
Run = ReconciliationRun.Status


def open_run(gateway=Gateway.STRIPE):
    """Start a comparison, or return None if one is already running."""
    ReconciliationRun.objects.filter(
        gateway=gateway, status=Run.RUNNING, started_at__lt=timezone.now() - timedelta(minutes=30)
    ).update(status=Run.FAILED, last_error="Stopped before it finished.", finished_at=timezone.now())
    try:
        with transaction.atomic(using="payment"):
            return ReconciliationRun.objects.create(gateway=gateway)
    except IntegrityError:
        return None


def run(reconciliation):
    try:
        _compare(reconciliation)
    except Exception as exc:
        logger.exception("Reconciliation failed")
        reconciliation.status, reconciliation.last_error = Run.FAILED, str(exc)[:2000]
    else:
        reconciliation.status = Run.COMPLETED
    reconciliation.finished_at = timezone.now()
    reconciliation.save()


def _compare(reconciliation):
    name = reconciliation.gateway
    gateway = get_gateway(name)
    previous = ReconciliationRun.objects.filter(gateway=name, status=Run.COMPLETED).first()
    first_payment = PaymentIntent.objects.filter(gateway=name).order_by("created_at").first()
    if previous:
        since = previous.started_at - timedelta(days=3)  # Overlap, so nothing falls between two runs
    else:
        since = (first_payment.created_at if first_payment else timezone.now()) - timedelta(days=1)

    for dispute in gateway.list_disputes(timezone.now() - timedelta(days=180)):  # They stay open for months
        apply_dispute_update(name, dispute)
    for line in gateway.list_ledger(since):
        save_line(name, line)
    # A payout can still fail days after it was sent
    for update in gateway.list_payouts(since - timedelta(days=14)):
        payout, _ = Payout.objects.update_or_create(
            provider_payout_id=update.provider_payout_id,
            defaults={
                "gateway": name, "amount": update.amount, "currency": update.currency, "status": update.status,
                "arrival_date": update.arrival_date, "automatic": update.automatic,
            },
        )
        if payout.automatic and payout.status == "paid":
            for line in gateway.payout_ledger(payout.provider_payout_id):
                save_line(name, line, payout)


def save_line(gateway, line, payout=None):
    if line.refund:
        apply_refund_update(gateway, line.refund)
    payment = line.provider_payment_id and PaymentIntent.objects.filter(
        gateway=gateway, provider_payment_id=line.provider_payment_id
    ).first()

    expected = None
    if line.kind == "payment" and payment:
        expected = (payment.amount, payment.currency)
    elif line.kind == "refund" and payment:
        refund = PaymentRefund.objects.filter(provider_refund_id=line.refund.provider_refund_id).first()
        expected = refund and (refund.amount, payment.currency)
    if line.kind == "other":
        match = Match.NOT_NEEDED
    elif not expected:
        match = Match.UNKNOWN
    else:
        match = Match.MATCHED if expected == (line.source_amount, line.source_currency) else Match.DIFFERENT

    values = {
        "gateway": gateway,
        "payment_intent": payment or None,
        "amount": line.amount, "fee": line.fee, "net": line.net, "currency": line.currency,
        "source_amount": line.source_amount, "source_currency": line.source_currency,
        "transaction_type": line.transaction_type, "description": line.description,
        "occurred_at": line.occurred_at, "available_on": line.available_on,
        "match": match,
    }
    if payout:
        values["payout"] = payout
    existing = ReconciliationEntry.objects.filter(provider_transaction_id=line.provider_transaction_id).first()
    if existing and existing.match == Match.RESOLVED:
        values.pop("match")  # Finance has already explained it
    ReconciliationEntry.objects.update_or_create(
        provider_transaction_id=line.provider_transaction_id, defaults=values
    )


def _last_completed():
    """The last successful comparison of each gateway in use, or None where there was none."""
    runs = ReconciliationRun.objects.filter(status=Run.COMPLETED)
    return {name: runs.filter(gateway=name).first() for name in configured_gateways()}


def last_checked():
    """When everything was last compared: the oldest of the gateways. None if one was never compared."""
    runs = list(_last_completed().values())
    return min(r.finished_at for r in runs) if runs and all(runs) else None


def latest_status():
    """One answer for all gateways. A problem with any of them is shown."""
    latest = [ReconciliationRun.objects.filter(gateway=name).first() for name in configured_gateways()]
    found = {run.status for run in latest if run}
    return next((s for s in (Run.RUNNING, Run.FAILED, Run.COMPLETED) if s in found), None)


def missing_at_gateway():
    """Payments DRP counted, but the gateway's ledger does not show."""
    expected = Q(pk__in=[])
    for name, last in _last_completed().items():
        if last:
            expected |= Q(gateway=name, confirmed_at__lt=last.started_at - get_gateway(name).ledger_delay)
    return PaymentIntent.objects.filter(expected, ledger_entries=None)


@transaction.atomic(using="payment")
def resolve(entry_id, note, resolved_by):
    entry = ReconciliationEntry.objects.select_for_update().get(id=entry_id)
    if entry.match in ReconciliationEntry.EXCEPTIONS:
        entry.match = Match.RESOLVED
        entry.resolution_note = note
        entry.resolved_by_id = resolved_by.id
        entry.resolved_at = timezone.now()
        entry.save()
    return entry


def serialize_payout(payout):
    total = payout.entries.aggregate(amount=Sum("amount"), fee=Sum("fee"), net=Sum("net"))
    if not payout.automatic:
        result = "manual"
    elif payout.status != "paid":
        result = "waiting" if payout.status in ("pending", "in_transit") else "failed"
    elif total["net"] != payout.amount:
        result = "difference"
    else:
        result = "exceptions" if payout.entries.filter(match__in=ReconciliationEntry.EXCEPTIONS).exists() else "reconciled"
    return {
        "id": str(payout.id),
        "gateway": payout.get_gateway_display(),
        "reference": payout.provider_payout_id,
        "arrival_date": payout.arrival_date,
        "amount_cents": payout.amount,
        "currency": payout.currency,
        "gross_cents": total["amount"] or 0,
        "fee_cents": total["fee"] or 0,
        "net_cents": total["net"] or 0,
        "entries": payout.entries.count(),
        "result": result,
    }


def serialize_entry(entry):
    return {
        "id": str(entry.id),
        "gateway": entry.get_gateway_display(),
        "reference": entry.provider_transaction_id,
        "type": entry.transaction_type,
        "description": entry.description,
        "occurred_at": entry.occurred_at,
        "amount_cents": entry.source_amount if entry.source_amount is not None else entry.amount,
        "currency": entry.source_currency or entry.currency,
        "match": entry.match,
        "payment_id": str(entry.payment_intent_id) if entry.payment_intent_id else None,
        "expected_cents": entry.payment_intent.amount if entry.payment_intent else None,
    }
