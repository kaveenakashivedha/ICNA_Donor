"""The Donation service's public interface. Other services call this, never the tables."""
from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import Count, F, Q, Sum
from django.db.models.functions import ExtractYear
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from donation.models import Donation, DonationOutboxEvent, TaxStatus

# Gifts that count towards giving totals, less anything refunded
COUNTED = [Donation.Status.CONFIRMED, Donation.Status.PARTIALLY_REFUNDED]


@transaction.atomic(using="donation")
def record_online_donation(event):
    """Create the donation for a completed payment. Repeating the event changes nothing."""
    designation = event["designation"]
    donation, created = Donation.objects.get_or_create(
        payment_intent_id=event["payment_id"],
        defaults={
            "donor_id": event["donor_id"],
            "donor_name": event["donor_name"],
            "donor_email": event["donor_email"],
            "channel": Donation.Channel.ONLINE,
            "status": Donation.Status.CONFIRMED,
            "tax_status": TaxStatus.ELIGIBLE,
            "amount": Decimal(event["amount_cents"]) / 100,
            "currency": event["currency"].upper(),
            "donate_to": designation.get("donate_to", ""),
            "donation_type": designation.get("donation_type", ""),
            "project": designation.get("project", ""),
            "dedication_message": designation.get("message", ""),
            "donated_at": parse_datetime(event["paid_at"]),
        },
    )
    if created:
        # The thank-you email uses this, and the Salesforce sync (phase 7) will too
        DonationOutboxEvent.record("DonationConfirmed", {"donation_id": donation.id}, donation.id)
    return donation


@transaction.atomic(using="donation")
def record_payment_change(state):
    """Bring a donation in line with its payment after a refund or dispute. Safe to repeat."""
    # If the donation is not recorded yet this raises, and the event is tried again
    donation = Donation.objects.select_for_update().get(payment_intent_id=state["payment_id"])
    refunded = min(Decimal(state["refunded_cents"]) / 100, donation.amount)
    if state["disputed"]:
        status, tax_status = Donation.Status.DISPUTED, TaxStatus.PENDING
    elif refunded == donation.amount:
        status, tax_status = Donation.Status.REFUNDED, TaxStatus.NOT_ELIGIBLE
    else:
        status = Donation.Status.PARTIALLY_REFUNDED if refunded else Donation.Status.CONFIRMED
        tax_status = TaxStatus.ELIGIBLE
    if (donation.status, donation.refunded_amount) == (status, refunded):
        return donation
    refunded_now = refunded - donation.refunded_amount
    donation.status, donation.tax_status, donation.refunded_amount = status, tax_status, refunded
    donation.save()
    DonationOutboxEvent.record(
        "DonationChanged",
        {"donation_id": donation.id, "status": status, "refunded_now_cents": cents(refunded_now)},
        donation.id,
    )
    return donation


def cents(amount):
    return int((amount or 0) * 100)


def serialize_donation(donation):
    return {
        "id": str(donation.id),
        "date": donation.donated_at,
        "amount_cents": cents(donation.amount),
        "refunded_cents": cents(donation.refunded_amount),
        "channel": donation.channel,
        "status": donation.status,
        "donate_to": donation.donate_to,
        "donation_type": donation.donation_type,
        "project": donation.project,
    }


def all_donations(search="", status="", channel=""):
    """Every donation, for Finance."""
    donations = Donation.objects.all()
    for word in search.split():
        donations = donations.filter(Q(donor_name__icontains=word) | Q(donor_email__icontains=word))
    if status:
        donations = donations.filter(status=status)
    return donations.filter(channel=channel) if channel else donations


def donor_donations(donor_id, year=None):
    donations = Donation.objects.filter(donor_id=donor_id)
    return donations.filter(donated_at__year=year) if year else donations


def _totals(donations, *fields):
    rows = donations.order_by().values(*fields).annotate(
        total=Sum(F("amount") - F("refunded_amount")), gifts=Count("id")
    )
    return [{**{f: r[f] for f in fields}, "total_cents": cents(r["total"]), "gifts": r["gifts"]} for r in rows]


def giving_summary(donor_id, year=None):
    """Totals for one donor, optionally for one calendar year."""
    everything = donor_donations(donor_id).filter(status__in=COUNTED)
    selected = donor_donations(donor_id, year).filter(status__in=COUNTED)

    def largest_first(rows):
        return sorted(rows, key=lambda r: -r["total_cents"])

    by_organization = largest_first(_totals(selected, "donate_to"))
    total, gifts = sum(r["total_cents"] for r in by_organization), sum(r["gifts"] for r in by_organization)
    return {
        "total_cents": total,
        "gifts": gifts,
        "average_cents": round(total / gifts) if gifts else 0,
        "by_year": sorted(_totals(everything.annotate(year=ExtractYear("donated_at")), "year"), key=lambda r: -r["year"]),
        "by_organization": by_organization,
    }


def dashboard_giving(donor_id):
    """Everything the donor dashboard shows about giving."""
    this_year = timezone.localdate().year
    summary = giving_summary(donor_id)
    years = {r["year"]: r["total_cents"] for r in summary["by_year"]}
    recent_types = donor_donations(donor_id).filter(
        status__in=COUNTED, donated_at__gte=timezone.now() - timedelta(days=5 * 365)
    )
    return {
        "year": this_year,
        "giving_current_year_cents": years.get(this_year, 0),
        "giving_prior_year_cents": years.get(this_year - 1, 0),
        "causes": [r["donate_to"] for r in summary["by_organization"] if r["donate_to"]],
        "impact": sorted(_totals(recent_types, "donation_type"), key=lambda r: -r["total_cents"]),
        "recent_donations": [serialize_donation(d) for d in donor_donations(donor_id)[:5]],
    }
