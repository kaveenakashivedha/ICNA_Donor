"""Turns donation events into emails. Each function only writes the email: sending happens elsewhere."""
from django.conf import settings
from django.utils import timezone

from communication.services import queue_email
from core.services import Contact, contacts, finance_contacts
from donation.models import Donation, OfflineGiving, OfflinePledge, OfflineSubmission, ReviewStatus, TaxReceipt


def money(amount):
    return f"${amount:,.2f}"


def day(moment):
    local = timezone.localtime(moment)
    return f"{local:%B} {local.day}, {local.year}"


def link(path):
    return f"{settings.FRONTEND_URL.rstrip('/')}{path}"


def donor_of(record):
    """Who to write to: the donor's account, or the details on the record if they have none."""
    found = contacts([record.donor_id]).get(str(record.donor_id))
    return found or Contact(id="", email=record.donor_email, name=record.donor_name)


def write(key, contact, context, event, trigger_id):
    queue_email(
        key, contact, {"name": contact.name or "donor", **context}, dedupe_key=event["event_id"], trigger_id=trigger_id
    )


def gift_details(donation):
    parts = [donation.donate_to, donation.donation_type, donation.project]
    return {
        "amount": money(donation.amount), "date": day(donation.donated_at),
        "gift": ", ".join(p for p in parts if p) or "General giving",
    }


def donation_confirmed(event):
    donation = Donation.objects.get(id=event["donation_id"])
    context = {**gift_details(donation), "link": link("/portal/donations")}
    write("donation_confirmed", donor_of(donation), context, event, donation.id)


def donation_changed(event):
    refunded = event.get("refunded_now_cents", 0)
    if refunded > 0:  # Disputes are between the donor and their bank
        donation = Donation.objects.get(id=event["donation_id"])
        context = {**gift_details(donation), "refund": money(refunded / 100)}
        write("refund_made", donor_of(donation), context, event, donation.id)


def receipt_issued(event):
    receipt = TaxReceipt.objects.select_related("donation", "replaces").get(id=event["receipt_id"])
    if receipt.status != TaxReceipt.ReceiptStatus.ISSUED:
        return  # Cancelled in the meantime
    old = receipt.replaces
    write("receipt_ready", donor_of(receipt), {
        **gift_details(receipt.donation),
        "amount": money(receipt.amount),
        "number": receipt.receipt_number,
        "replaces": f"It replaces receipt {old.receipt_number}, which is no longer valid." if old else "",
        "link": link("/portal/receipts"),
    }, event, receipt.id)


def receipts_ready(event):
    receipt = TaxReceipt.objects.get(id=event["receipt_id"])  # Any of them: it names the donor
    write("receipts_ready", donor_of(receipt), {
        "year": event["year"], "count": event["count"], "amount": money(event["amount_cents"] / 100),
        "link": link("/portal/receipts"),
    }, event, event["batch_id"])


def receipt_voided(event):
    if event["replaced"]:
        return  # The email about the new receipt says so
    receipt = TaxReceipt.objects.get(id=event["receipt_id"])
    write("receipt_cancelled", donor_of(receipt), {
        "number": receipt.receipt_number, "amount": money(receipt.amount), "reason": receipt.void_reason,
    }, event, receipt.id)


def _offline(model, key, status):
    def handle(event):
        record = model.objects.get(id=event["id"])
        if record.review_status != status:
            return  # Something newer happened, which has its own email
        by_donor = record.submitted_by == OfflineSubmission.SubmittedBy.DONOR
        if key == "offline_cancelled" and record.reviewed_by_id == record.donor_id:
            return  # Donors know what they cancelled themselves
        context = {
            "record": "pledge" if model is OfflinePledge else "donation", "amount": money(record.amount),
            "note": record.review_note, "link": link("/portal/offline"),
        }
        donor = donor_of(record)
        if key != "offline_received" or by_donor:
            write(key, donor, context, event, record.id)
        if key == "offline_received":
            notice = {**context, "donor": record.donor_name or record.donor_email, "link": link("/staff/review")}
            for person in finance_contacts():
                # Not whoever entered it, and nobody reviews their own giving
                if person.id not in (str(record.entered_by_id), str(record.donor_id)):
                    write("finance_review", person, notice, event, record.id)
    return handle


HANDLERS = {
    "DonationConfirmed": donation_confirmed,
    "DonationChanged": donation_changed,
    "TaxReceiptIssued": receipt_issued,
    "TaxReceiptsReady": receipts_ready,
    "TaxReceiptVoided": receipt_voided,
    **{
        f"{prefix}{name}": _offline(model, key, status)
        for prefix, model in (("OfflineDonation", OfflineGiving), ("OfflinePledge", OfflinePledge))
        for name, key, status in (
            ("Submitted", "offline_received", ReviewStatus.PENDING),
            ("Approved", "offline_approved", ReviewStatus.APPROVED),
            ("Returned", "offline_returned", ReviewStatus.RETURNED),
            ("Cancelled", "offline_cancelled", ReviewStatus.CANCELLED),
        )
    },
}
