"""
Official tax receipts. Finance issues them, one gift at a time or for a whole year.

A receipt gets its number first (pending), then its PDF is made and stored (issued). If
storing fails, the scheduled check finishes it later with the same number and date.
"""
import logging
from datetime import timedelta
from decimal import Decimal

from django.conf import settings
from django.core.files.base import ContentFile
from django.db import IntegrityError, transaction
from django.db.models import F, Q, Sum
from django.template.loader import render_to_string
from django.utils import timezone

from core.services import contacts
from donation.models import (
    Donation, DonationOutboxEvent, OfflineGiving, ReceiptBatch, ReceiptIssuer, ReceiptSequence, TaxReceipt, TaxStatus,
)
from donation.services import COUNTED, cents
from drp.sharepoint import web_url

logger = logging.getLogger(__name__)
Status = TaxReceipt.ReceiptStatus
Batch = ReceiptBatch.BatchStatus


class ReceiptNotAllowed(Exception):
    pass


# --- Which gifts need a receipt ---


def eligible_amount(donation):
    """What can be receipted: the gift, less anything refunded."""
    if donation.status not in COUNTED or donation.tax_status != TaxStatus.ELIGIBLE:
        return Decimal(0)
    return donation.amount - donation.refunded_amount


def without_receipt(year):
    """Eligible gifts from one tax year that have no valid receipt."""
    return Donation.objects.filter(
        status__in=COUNTED, tax_status=TaxStatus.ELIGIBLE, donated_at__year=year, amount__gt=F("refunded_amount")
    ).exclude(
        id__in=TaxReceipt.objects.exclude(status=Status.VOID).values("donation_id")
    ).select_related("offline_detail").order_by("donated_at")


def to_correct():
    """Valid receipts that no longer match their gift, for example after a refund or dispute."""
    return TaxReceipt.objects.exclude(status=Status.VOID).exclude(
        donation__tax_status=TaxStatus.ELIGIBLE,
        donation__status__in=COUNTED,
        amount=F("donation__amount") - F("donation__refunded_amount"),
    )


def find_issuer(donate_to, issuers):
    """The charity that receipts this kind of gift. An issuer without a list covers the rest."""
    return next((i for i in issuers if donate_to in i.covers), None) or next((i for i in issuers if not i.covers), None)


def active_issuers():
    return list(ReceiptIssuer.objects.filter(is_active=True))


def is_in_kind(donation):
    detail = getattr(donation, "offline_detail", None)
    return bool(detail) and detail.method == OfflineGiving.GivingMethod.IN_KIND


def problem(donation, contact, issuers, user_id, *, name="", address="", description=""):
    """Why this gift cannot have a receipt yet, or nothing if it can."""
    if eligible_amount(donation) <= 0:
        return "This gift is not eligible for a tax receipt."
    if donation.donor_id and str(donation.donor_id) == str(user_id):
        return "Another finance administrator must issue receipts for your own giving."
    if not find_issuer(donation.donate_to, issuers):
        return f"No receipt issuer covers {donation.donate_to or 'general giving'}."
    if not (name or (contact and contact.name) or donation.donor_name):
        return "The donor's name is missing."
    if not (address or (contact and contact.address)):
        return "The donor's address is missing."
    if is_in_kind(donation) and not description:
        return "A gift in kind needs a description of what was given."
    return ""


# --- One receipt ---


def next_number(issuer, year):
    series = f"{issuer.receipt_prefix}-{year}"
    if not settings.RECEIPTS_LIVE:
        series = f"SAMPLE-{series}"  # Samples never use up official numbers
    ReceiptSequence.objects.get_or_create(series=series)
    sequence = ReceiptSequence.objects.select_for_update().get(series=series)
    sequence.last_number += 1
    sequence.save()
    return f"{series}-{sequence.last_number:06d}"


@transaction.atomic(using="donation")
def prepare(donation_id, user_id, *, name="", address="", description="", expected_cents=None, batch=None):
    """
    Give a gift its numbered receipt, without the PDF. `expected_cents` is the amount
    Finance saw, so a refund made in the meantime is never receipted by mistake.
    """
    donation = Donation.objects.select_for_update().get(id=donation_id)
    if donation.tax_receipts.exclude(status=Status.VOID).exists():
        raise ReceiptNotAllowed("This gift already has a receipt.")
    contact = contacts([donation.donor_id]).get(str(donation.donor_id))
    issuers = active_issuers()
    reason = problem(donation, contact, issuers, user_id, name=name, address=address, description=description)
    if reason:
        raise ReceiptNotAllowed(reason)
    amount = eligible_amount(donation)
    if expected_cents is not None and expected_cents != cents(amount):
        raise ReceiptNotAllowed("The gift changed after you opened this page. Please check the amount again.")

    issuer = find_issuer(donation.donate_to, issuers)
    year = timezone.localtime(donation.donated_at).year
    is_sample = not settings.RECEIPTS_LIVE
    return TaxReceipt.objects.create(
        donation=donation,
        issuer=issuer,
        batch=batch,
        # A new receipt says which cancelled one it replaces
        replaces=donation.tax_receipts.filter(replaced_by=None, is_sample=is_sample).order_by("-created_at").first(),
        donor_id=donation.donor_id,
        sf_contact_id=donation.sf_contact_id,
        donor_name=name or (contact and contact.name) or donation.donor_name,
        donor_email=(contact and contact.email) or donation.donor_email,
        donor_address=address or contact.address,
        receipt_number=next_number(issuer, year),
        tax_year=year,
        amount=amount,
        currency=donation.currency,
        is_sample=is_sample,
        property_description=description,
        issued_by_id=user_id,
        issued_at=timezone.now(),
    )


def render_pdf(receipt):
    from weasyprint import HTML

    def no_downloads(url):
        raise ValueError("Receipts do not load anything from outside.")

    html = render_to_string("donation/receipt.html", {
        "receipt": receipt,
        "issuer": receipt.issuer,
        "donation": receipt.donation,
        "received_on": timezone.localtime(receipt.donation.donated_at).date(),
        "issued_on": timezone.localtime(receipt.issued_at).date(),
    })
    return HTML(string=html, url_fetcher=no_downloads).write_pdf()


@transaction.atomic(using="donation")
def finish(receipt_id):
    """Make and store the PDF. Safe to repeat."""
    receipt = TaxReceipt.objects.select_for_update(of=("self",)).select_related(
        "donation", "issuer", "replaces", "batch"
    ).get(id=receipt_id)
    if receipt.status != Status.PENDING:
        return receipt
    receipt.pdf_file.save(f"{receipt.receipt_number}.pdf", ContentFile(render_pdf(receipt)), save=False)
    receipt.sharepoint_url = web_url(receipt.pdf_file)
    receipt.pdf_generated_at = timezone.now()
    receipt.status = Status.ISSUED
    receipt.save()
    # A running batch sends each donor one email at the end instead
    if not (receipt.batch and receipt.batch.status == Batch.RUNNING):
        DonationOutboxEvent.record("TaxReceiptIssued", {"receipt_id": receipt.id}, receipt.id)
    return receipt


def try_finish(receipt):
    """Finish now if possible. Otherwise the scheduled check does it."""
    try:
        return finish(receipt.id)
    except Exception:
        logger.exception("Could not make the PDF for receipt %s", receipt.id)
        return receipt


@transaction.atomic(using="donation")
def void(receipt_id, user_id, reason, replacing=False):
    """Cancel a receipt. It stays on record and its number is never used again."""
    receipt = TaxReceipt.objects.select_for_update().get(id=receipt_id)
    if receipt.status == Status.VOID:
        raise ReceiptNotAllowed("This receipt is already cancelled.")
    if receipt.donor_id and str(receipt.donor_id) == str(user_id):
        raise ReceiptNotAllowed("Another finance administrator must change receipts for your own giving.")
    donor_has_it = receipt.status == Status.ISSUED
    receipt.status, receipt.voided_at = Status.VOID, timezone.now()
    receipt.void_reason, receipt.voided_by_id = reason, user_id
    receipt.save()
    if donor_has_it:
        DonationOutboxEvent.record("TaxReceiptVoided", {"receipt_id": receipt.id, "replaced": replacing}, receipt.id)
    return receipt


@transaction.atomic(using="donation")
def replace(receipt_id, user_id, reason, **details):
    """Cancel a receipt and give the gift a new one. If the new one is not allowed, the old one stays."""
    old = void(receipt_id, user_id, reason, replacing=True)
    return prepare(old.donation_id, user_id, **details)


# --- A whole year ---


def open_batch(year, user_id):
    """Start a yearly run, or return None if one is already running."""
    try:
        with transaction.atomic(using="donation"):
            return ReceiptBatch.objects.create(
                tax_year=year, initiated_by_id=user_id, status=Batch.RUNNING, started_at=timezone.now(),
                total_receipts=without_receipt(year).count(),
            )
    except IntegrityError:
        return None


def run_batch(batch):
    """Issue every receipt that can be issued. If it stops halfway, running it again continues it."""
    ready = []
    waiting = list(without_receipt(batch.tax_year))
    people, issuers = contacts(d.donor_id for d in waiting), active_issuers()
    for donation in waiting:
        if not problem(donation, people.get(str(donation.donor_id)), issuers, batch.initiated_by_id):
            ready.append(donation.id)
    for count, donation_id in enumerate(ready, 1):
        try:
            try_finish(prepare(donation_id, batch.initiated_by_id, batch=batch))
        except ReceiptNotAllowed as exc:
            logger.info("No receipt for donation %s: %s", donation_id, exc)  # It changed since the list was made
        if count % 20 == 0:
            _progress(batch)
    for receipt in batch.receipts.filter(status=Status.PENDING):
        try_finish(receipt)

    with transaction.atomic(using="donation"):
        locked = ReceiptBatch.objects.select_for_update().get(id=batch.id)
        if locked.status != Batch.RUNNING:
            return
        _progress(locked, status=Batch.COMPLETED, completed_at=timezone.now())
        # One email per donor, however many gifts they made
        totals = batch.receipts.filter(status=Status.ISSUED).order_by().values("donor_id", "donor_email")
        for row in totals.annotate(total=Sum("amount")):
            receipts = batch.receipts.filter(
                status=Status.ISSUED, donor_id=row["donor_id"], donor_email=row["donor_email"]
            )
            DonationOutboxEvent.record("TaxReceiptsReady", {
                "batch_id": batch.id, "year": batch.tax_year, "receipt_id": receipts.first().id,
                "count": receipts.count(), "amount_cents": cents(row["total"]),
            }, batch.id, soon=False)


def _progress(batch, **changes):
    batch.generated_count = batch.receipts.exclude(status=Status.VOID).count()
    batch.failed_count = max(batch.total_receipts - batch.generated_count, 0)
    for name, value in changes.items():
        setattr(batch, name, value)
    batch.save()


def finish_waiting():
    """Scheduled: complete receipts and batches that were interrupted."""
    now = timezone.now()
    for receipt in TaxReceipt.objects.filter(
        ~Q(batch__status=Batch.RUNNING), status=Status.PENDING, created_at__lt=now - timedelta(minutes=2)
    ):
        try_finish(receipt)
    for batch in ReceiptBatch.objects.filter(status=Batch.RUNNING, updated_at__lt=now - timedelta(minutes=15)):
        batch.save()  # Marks it as moving, so the next check leaves it alone
        run_batch(batch)


# --- For the API ---


def serialize_receipt(receipt):
    """What the donor may see."""
    return {
        "id": str(receipt.id),
        "number": receipt.receipt_number,
        "tax_year": receipt.tax_year,
        "amount_cents": cents(receipt.amount),
        "status": receipt.status,
        "is_sample": receipt.is_sample,
        "issuer": receipt.issuer.legal_name if receipt.issuer else "",
        "donated_at": receipt.donation.donated_at,
        "donate_to": receipt.donation.donate_to,
        "donation_type": receipt.donation.donation_type,
        "issued_at": receipt.issued_at,
        "voided_at": receipt.voided_at,
        "void_reason": receipt.void_reason,
    }


def serialize_for_finance(receipt):
    donation = receipt.donation
    now_eligible = cents(eligible_amount(donation))
    return {
        **serialize_receipt(receipt),
        "donation_id": str(donation.id),
        "donor_name": receipt.donor_name,
        "donor_email": receipt.donor_email,
        "donor_address": receipt.donor_address,
        "property_description": receipt.property_description,
        "eligible_cents": now_eligible,
        "gift_status": donation.status,
        "needs_correction": receipt.status != Status.VOID and now_eligible != cents(receipt.amount),
    }
