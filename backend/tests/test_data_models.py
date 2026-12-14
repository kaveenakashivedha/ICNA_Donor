import uuid
from datetime import date, timedelta
from decimal import Decimal

import pytest
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction
from django.db.models import ProtectedError
from django.utils import timezone

from core.models import OutboxEvent
from donation.models import (
    Donation,
    DonationOutboxEvent,
    OfflineGiving,
    OfflinePledge,
    ReceiptIssuer,
    ReviewStatus,
    TaxReceipt,
    TaxStatus,
)
from payment.models import PaymentOutboxEvent

pytestmark = pytest.mark.django_db(databases=["default", "donation", "payment"])


def make_donation(**kwargs):
    defaults = {"donor_id": uuid.uuid4(), "amount": Decimal("250.00"), "donated_at": timezone.now()}
    return Donation.objects.create(**{**defaults, **kwargs})


def make_offline(**kwargs):
    defaults = {
        "donor_id": uuid.uuid4(),
        "entered_by_id": uuid.uuid4(),
        "amount": Decimal("100.00"),
        "method": OfflineGiving.GivingMethod.E_TRANSFER,
        "received_date": date(2026, 10, 8),
    }
    return OfflineGiving.objects.create(**{**defaults, **kwargs})


def make_receipt(donation, number, **kwargs):
    defaults = {"donor_id": donation.donor_id, "tax_year": 2026, "amount": donation.amount}
    return TaxReceipt.objects.create(donation=donation, receipt_number=number, **{**defaults, **kwargs})


def make_issuer():
    return ReceiptIssuer.objects.create(
        legal_name="Test Charity", registration_number="123456789RR0001", address="1 Test St"
    )


def assert_rejected(constraint, func, *args, **kwargs):
    with pytest.raises(IntegrityError, match=constraint), transaction.atomic(using="donation"):
        func(*args, **kwargs)


# --- Donations ---


def test_donation_stores_designation_and_defaults():
    donation = make_donation(donate_to="ICNA Relief", donation_type="Zakat", project="Winter Relief")
    donation.refresh_from_db()
    assert (donation.donate_to, donation.donation_type, donation.project) == (
        "ICNA Relief",
        "Zakat",
        "Winter Relief",
    )
    assert donation.status == Donation.Status.PENDING
    assert donation.tax_status == TaxStatus.PENDING
    assert donation.source_system == Donation.SourceSystem.DRP


def test_same_payment_cannot_create_two_donations():
    payment_id = uuid.uuid4()
    make_donation(payment_intent_id=payment_id)
    assert_rejected("payment_intent_id", make_donation, payment_intent_id=payment_id)


def test_same_source_record_cannot_be_imported_twice():
    source = {"source_system": Donation.SourceSystem.SALESFORCE, "source_donation_id": "006A"}
    make_donation(**source)
    assert_rejected("donation_unique_source_record", make_donation, **source)


def test_many_donations_without_a_source_id_are_allowed():
    make_donation()
    make_donation()
    assert Donation.objects.count() == 2


@pytest.mark.parametrize("amount", ["0.00", "-5.00"])
def test_donation_amount_must_be_positive(amount):
    assert_rejected("donation_amount_positive", make_donation, amount=Decimal(amount))


def test_refund_cannot_exceed_donation():
    make_donation(refunded_amount=Decimal("250.00"))
    assert_rejected("donation_refund_within_amount", make_donation, refunded_amount=Decimal("250.01"))


def test_donor_can_be_portal_user_or_salesforce_contact():
    make_donation(donor_id=None, sf_contact_id="003000000000001AAA")
    assert_rejected("donation_has_donor", make_donation, donor_id=None)


# --- Offline giving and pledges ---


def test_offline_gift_is_tax_eligible_only_after_approval():
    gift = make_offline()
    assert gift.submitted_by == OfflineGiving.SubmittedBy.DONOR
    assert gift.tax_status == TaxStatus.PENDING

    gift.review_status = ReviewStatus.RETURNED
    assert gift.tax_status == TaxStatus.PENDING
    gift.review_status = ReviewStatus.APPROVED
    assert gift.tax_status == TaxStatus.ELIGIBLE
    gift.review_status = ReviewStatus.CANCELLED
    assert gift.tax_status == TaxStatus.NOT_ELIGIBLE


def test_gifts_can_fulfil_a_pledge():
    pledge = OfflinePledge.objects.create(
        donor_id=uuid.uuid4(),
        entered_by_id=uuid.uuid4(),
        amount=Decimal("500.00"),
        frequency=OfflinePledge.Frequency.WEEKLY,
    )
    gift = make_offline(donor_id=pledge.donor_id, pledge=pledge)
    assert list(pledge.gifts.all()) == [gift]


# --- Receipts ---


def test_voided_receipt_can_be_replaced():
    donation = make_donation()
    first = make_receipt(donation, "R-1")
    assert_rejected("receipt_one_active_per_donation", make_receipt, donation, "R-2")

    first.status = TaxReceipt.ReceiptStatus.VOID
    first.save()
    second = make_receipt(donation, "R-2", replaces=first)
    assert first.replaced_by == second


def test_issued_receipt_needs_an_issuer():
    issued = TaxReceipt.ReceiptStatus.ISSUED
    assert_rejected("receipt_issued_has_issuer", make_receipt, make_donation(), "R-1", status=issued)

    issuer = make_issuer()
    make_receipt(make_donation(), "R-2", status=issued, issuer=issuer)
    with pytest.raises(ProtectedError):
        issuer.delete()


def test_issuer_registration_number_format():
    issuer = make_issuer()
    issuer.full_clean()
    issuer.registration_number = "12345"
    with pytest.raises(ValidationError):
        issuer.full_clean()


# --- Outbox ---


@pytest.mark.parametrize(
    "model, database",
    [(OutboxEvent, "default"), (DonationOutboxEvent, "donation"), (PaymentOutboxEvent, "payment")],
)
def test_outbox_event_is_stored_in_its_own_database(model, database):
    with transaction.atomic(using=database):
        event = model.record("TestEvent", {"amount": Decimal("10.50"), "id": uuid.uuid4()}, aggregate_id="abc")
    event.refresh_from_db()
    assert event._state.db == database
    assert event.status == model.Status.PENDING
    assert event.payload["amount"] == "10.50"


def test_outbox_event_rolls_back_with_the_donation():
    with pytest.raises(RuntimeError), transaction.atomic(using="donation"):
        donation = make_donation()
        DonationOutboxEvent.record("DonationConfirmed", {"id": donation.id}, donation.id)
        raise RuntimeError("something failed")
    assert Donation.objects.count() == 0
    assert DonationOutboxEvent.objects.count() == 0


@pytest.mark.django_db(databases=["donation"], transaction=True)
def test_outbox_event_requires_a_transaction():
    with pytest.raises(transaction.TransactionManagementError):
        DonationOutboxEvent.record("DonationConfirmed", {})


# --- Salesforce reconciliation ---


def test_reconciliation_queues_only_confirmed_unsynced_donations(monkeypatch):
    from tasks import donation_tasks

    confirmed = make_donation(status=Donation.Status.CONFIRMED)
    make_donation(status=Donation.Status.PENDING)
    make_donation(status=Donation.Status.CONFIRMED, sf_opportunity_id="006A", sf_sync_status="synced")
    Donation.objects.update(created_at=timezone.now() - timedelta(hours=1))

    queued = []
    monkeypatch.setattr(donation_tasks.sync_donation_to_salesforce, "delay", queued.append)
    donation_tasks.reconcile_missing_salesforce_records()
    assert queued == [str(confirmed.id)]
