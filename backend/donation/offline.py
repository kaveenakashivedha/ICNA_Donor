"""
Offline giving: cash, cheques, e-transfers, deposits and pledges.
Donors and Finance submit records here. Nothing counts as a donation until Finance approves it.
"""
import uuid
from datetime import datetime, time
from decimal import Decimal
from pathlib import Path

from django.db import transaction
from django.utils import timezone

from donation.models import (
    Donation, DonationOutboxEvent, OfflineGiving, OfflinePledge, OfflineSubmission, ReviewStatus, TaxStatus,
)
from donation.services import cents
from drp.sharepoint import web_url

KINDS = {"gifts": OfflineGiving, "pledges": OfflinePledge}
EVENT_PREFIX = {OfflineGiving: "OfflineDonation", OfflinePledge: "OfflinePledge"}


class ReviewConflict(Exception):
    """The record was changed or reviewed by someone else in the meantime."""


class OwnGivingReview(Exception):
    """Nobody may approve their own giving."""


def _event(record, name):
    payload = {"id": record.id, "donor_id": record.donor_id}
    if isinstance(record, OfflineGiving) and record.donation_id:
        payload["donation_id"] = record.donation_id
    # The emails use these, and the Salesforce sync (phase 7) will too
    DonationOutboxEvent.record(f"{EVENT_PREFIX[type(record)]}{name}", payload, record.id)


# A donor can still work on a record that Finance returned. Finance waits for it to come back.
DONOR_CAN_CHANGE = (ReviewStatus.PENDING, ReviewStatus.RETURNED)


def _lock(model, record_id, allowed=(ReviewStatus.PENDING,)):
    record = model.objects.select_for_update().get(id=record_id)
    if record.review_status not in allowed:
        raise ReviewConflict(f"This record is already {record.get_review_status_display().lower()}.")
    return record


def _assign(record, data):
    data = dict(data)
    proof = data.pop("proof", None)
    data["amount"] = Decimal(data.pop("amount_cents")) / 100
    for field, value in data.items():
        setattr(record, field, value)
    if proof:
        old, storage = record.proof_file.name, record.proof_file.storage
        record.proof_file_name = Path(proof.name).name[-255:]
        record.proof_file.save(f"{uuid.uuid4().hex}{proof.safe_extension}", proof, save=False)
        record.sharepoint_document_url = web_url(record.proof_file)
        if old:
            transaction.on_commit(lambda: storage.delete(old), using="donation")


@transaction.atomic(using="donation")
def submit(model, donor, data, entered_by, approve_now=False):
    """Save a new record for a donor, entered by the donor or by Finance."""
    record = model(
        donor_id=donor.id,
        donor_name=donor.full_name,
        donor_email=donor.email,
        entered_by_id=entered_by.id,
        submitted_by=(
            OfflineSubmission.SubmittedBy.DONOR if donor.id == entered_by.id else OfflineSubmission.SubmittedBy.STAFF
        ),
    )
    _assign(record, data)
    record.save()
    _event(record, "Submitted")
    if approve_now:
        record = approve(model, record.id, entered_by)
    return record


@transaction.atomic(using="donation")
def update(model, record_id, data, by_donor=False):
    """Save changes. A returned record goes back to Finance when the donor saves it."""
    record = _lock(model, record_id, DONOR_CAN_CHANGE if by_donor else (ReviewStatus.PENDING,))
    _assign(record, data)
    if record.review_status == ReviewStatus.RETURNED:
        record.review_status = ReviewStatus.PENDING
        record.reviewed_by_id = record.reviewed_at = None
        _event(record, "Submitted")
    record.save()
    return record


@transaction.atomic(using="donation")
def send_back(model, record_id, reviewer, note):
    """Ask the donor to correct something. The note tells them what."""
    record = _lock(model, record_id)
    _review(record, ReviewStatus.RETURNED, reviewer, note)
    _event(record, "Returned")
    return record


@transaction.atomic(using="donation")
def cancel(model, record_id, cancelled_by, note="", by_donor=False):
    record = _lock(model, record_id, DONOR_CAN_CHANGE if by_donor else (ReviewStatus.PENDING,))
    _review(record, ReviewStatus.CANCELLED, cancelled_by, note)
    _event(record, "Cancelled")
    return record


@transaction.atomic(using="donation")
def approve(model, record_id, reviewer, version=None):
    """
    Approve a record. An approved gift becomes a confirmed, tax-eligible donation.
    `version` is what the reviewer saw, so a later edit by the donor is never approved unseen.
    """
    record = _lock(model, record_id)
    if record.donor_id == reviewer.id:
        raise OwnGivingReview()
    if version is not None and version != record_version(record):
        raise ReviewConflict("This record was changed after you opened it. Please check it again.")
    if model is OfflineGiving:
        record.donation = Donation.objects.create(
            donor_id=record.donor_id,
            sf_contact_id=record.sf_contact_id,
            donor_name=record.donor_name,
            donor_email=record.donor_email,
            donate_to=record.donate_to,
            donation_type=record.donation_type,
            project=record.project,
            channel=Donation.Channel.OFFLINE,
            status=Donation.Status.CONFIRMED,
            tax_status=TaxStatus.ELIGIBLE,
            amount=record.amount,
            currency=record.currency,
            dedication_message=record.message,
            # Only the date is known. Noon keeps it on that date, and in that tax year.
            donated_at=timezone.make_aware(datetime.combine(record.received_date, time(12))),
        )
    _review(record, ReviewStatus.APPROVED, reviewer)
    _event(record, "Approved")
    return record


def _review(record, status, reviewer, note=""):
    record.review_status = status
    record.reviewed_by_id = reviewer.id
    record.reviewed_at = timezone.now()
    record.review_note = note
    record.save()


def record_version(record):
    return record.updated_at.isoformat()


def serialize_offline(record):
    data = {
        "id": str(record.id),
        "amount_cents": cents(record.amount),
        "donor_id": str(record.donor_id) if record.donor_id else None,
        "donor_name": record.donor_name,
        "donor_email": record.donor_email,
        "donate_to": record.donate_to,
        "donation_type": record.donation_type,
        "project": record.project,
        "message": record.message,
        "review_status": record.review_status,
        "review_note": record.review_note,
        "reviewed_at": record.reviewed_at,
        "submitted_by": record.submitted_by,
        "created_at": record.created_at,
        "version": record_version(record),
    }
    if isinstance(record, OfflineGiving):
        return {
            **data,
            "kind": "gifts",
            "method": record.method,
            "received_date": record.received_date,
            "notes": record.notes,
            "tax_status": record.tax_status,
            "proof_file_name": record.proof_file_name if record.proof_file else "",
        }
    return {
        **data,
        "kind": "pledges",
        "frequency": record.frequency,
        "next_expected_date": record.next_expected_date,
        "end_date": record.end_date,
    }
