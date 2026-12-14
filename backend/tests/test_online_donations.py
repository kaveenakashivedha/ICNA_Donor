import hashlib
import hmac
import json
import time
import uuid
from datetime import datetime, timedelta, timezone as tz
from decimal import Decimal

import pytest
import stripe
from django.utils import timezone
from rest_framework.test import APIClient

from core.models import DRPRole, PortalUser, UserRole
from donation.models import Donation, DonationOutboxEvent
from drp.outbox import MAX_ATTEMPTS
from payment.models import PaymentDispute, PaymentIntent, PaymentOutboxEvent, WebhookEvent
from tasks.payment_tasks import check_pending_payments, deliver_payment_events

pytestmark = pytest.mark.django_db(databases=["default", "donation", "payment"])

SECRET = "whsec_unit_test"
GIFT = {"amount": 25000, "donate_to": "ICNA Relief", "donation_type": "Zakat", "project": "Winter Relief"}


@pytest.fixture(autouse=True)
def stripe_api(settings, monkeypatch):
    """A stand-in for Stripe that remembers sessions, so tests can mark them paid."""
    settings.STRIPE_SECRET_KEY = "sk_test_unit"
    settings.STRIPE_WEBHOOK_SECRET = SECRET
    settings.PAYPAL_CLIENT_ID = ""
    sessions = {}

    def create(**params):
        session = {
            "id": f"cs_{len(sessions) + 1}_{uuid.uuid4().hex[:6]}",
            "url": "https://checkout.stripe.test/pay",
            "status": "open",
            "payment_status": "unpaid",
            "payment_intent": None,
            "amount_total": params["line_items"][0]["price_data"]["unit_amount"],
            "currency": params["line_items"][0]["price_data"]["currency"],
            "metadata": params["metadata"],
        }
        sessions[session["id"]] = session
        return stripe.checkout.Session.construct_from(session, "sk")

    monkeypatch.setattr(stripe.checkout.Session, "create", create)
    monkeypatch.setattr(
        stripe.checkout.Session, "retrieve",
        lambda id, **kw: stripe.checkout.Session.construct_from(sessions[id], "sk"),
    )
    monkeypatch.setattr("payment.services._deliver_soon", lambda: None)
    return sessions


@pytest.fixture
def donor():
    user = PortalUser.objects.create_user("donor@example.com", first_name="Amina", last_name="Yusuf")
    UserRole.objects.create(user=user, role=DRPRole.DONOR)
    return user


@pytest.fixture
def api(donor):
    client = APIClient()
    client.force_authenticate(donor)
    return client


def start(api, **overrides):
    response = api.post("/api/v1/payments/checkout-session/", {**GIFT, **overrides}, format="json")
    assert response.status_code == 201, response.data
    return PaymentIntent.objects.get(id=response.data["payment_id"])


def pay(stripe_api, payment):
    session = stripe_api[payment.provider_session_id]
    session.update(status="complete", payment_status="paid", payment_intent=f"pi_{payment.id}")
    return session


def webhook(obj, kind="checkout.session.completed", event_id=None, secret=SECRET):
    body = json.dumps({
        "id": event_id or f"evt_{uuid.uuid4().hex}", "object": "event", "type": kind, "data": {"object": obj},
    })
    stamp = int(time.time())
    signature = hmac.new(secret.encode(), f"{stamp}.{body}".encode(), hashlib.sha256).hexdigest()
    return APIClient().post(
        "/api/v1/payments/webhook/", body, content_type="application/json",
        HTTP_STRIPE_SIGNATURE=f"t={stamp},v1={signature}",
    )


def give(donor, amount, when=None, **kwargs):
    return Donation.objects.create(**{
        "donor_id": donor.id, "amount": Decimal(amount), "status": "confirmed",
        "donated_at": when or timezone.now(), **kwargs,
    })


# --- Checkout ---


def test_checkout_saves_a_pending_payment(api, donor, stripe_api):
    payment = start(api)
    assert (payment.status, payment.amount, payment.currency) == ("pending", 25000, "cad")
    assert (payment.donor_id, payment.donor_email) == (donor.id, "donor@example.com")
    assert stripe_api[payment.provider_session_id]["metadata"] == {"payment_id": str(payment.id)}
    assert Donation.objects.count() == 0  # Nothing is a donation until the money arrives


@pytest.mark.parametrize("bad", [
    {"amount": 0}, {"amount": 99}, {"amount": -500}, {"amount": "abc"}, {"amount": 10**9}, {"donate_to": "Someone else"},
])
def test_checkout_rejects_bad_input(api, bad):
    assert api.post("/api/v1/payments/checkout-session/", {**GIFT, **bad}, format="json").status_code == 400
    assert PaymentIntent.objects.count() == 0


def test_checkout_failure_is_recorded_without_leaking_details(api, monkeypatch):
    def fail(**kwargs):
        raise stripe.APIConnectionError("secret detail")

    monkeypatch.setattr(stripe.checkout.Session, "create", fail)
    response = api.post("/api/v1/payments/checkout-session/", GIFT, format="json")
    assert response.status_code == 503
    assert "secret detail" not in json.dumps(response.data)
    assert PaymentIntent.objects.get().status == "failed"


def test_checkout_explains_missing_keys(api, settings):
    settings.STRIPE_SECRET_KEY = "sk_test_"
    response = api.post("/api/v1/payments/checkout-session/", GIFT, format="json")
    assert response.status_code == 503
    assert "not set up" in response.data["error"]["detail"]


# --- Confirmation ---


def test_paid_gift_appears_exactly_once_however_often_it_is_reported(api, donor, stripe_api):
    payment = start(api, message="For my mother")
    session = pay(stripe_api, payment)

    assert webhook(session, event_id="evt_1").status_code == 200
    assert webhook(session, event_id="evt_1").status_code == 200  # Stripe repeats itself
    assert webhook(session, event_id="evt_2").status_code == 200  # A second event for the same payment
    assert api.get(f"/api/v1/payments/{payment.id}/").data["status"] == "succeeded"
    check_pending_payments()
    deliver_payment_events()
    deliver_payment_events()

    donation = Donation.objects.get()
    assert (donation.amount, donation.currency, donation.status) == (Decimal("250.00"), "CAD", "confirmed")
    assert (donation.donate_to, donation.donation_type, donation.project) == ("ICNA Relief", "Zakat", "Winter Relief")
    assert (donation.payment_intent_id, donation.donor_id) == (payment.id, donor.id)
    assert donation.dedication_message == "For my mother"
    assert DonationOutboxEvent.objects.filter(event_type="DonationConfirmed").count() == 1
    assert api.get("/api/v1/donations/").data["count"] == 1


def test_redelivered_event_does_not_duplicate(api, stripe_api):
    webhook(pay(stripe_api, start(api)))
    deliver_payment_events()
    PaymentOutboxEvent.objects.update(status="pending")  # As if we crashed before marking it delivered
    deliver_payment_events()
    assert Donation.objects.count() == 1


def test_thank_you_page_confirms_when_the_webhook_is_late(api, stripe_api):
    payment = start(api)
    assert api.get(f"/api/v1/payments/{payment.id}/").data["status"] == "pending"
    pay(stripe_api, payment)
    assert api.get(f"/api/v1/payments/{payment.id}/").data["status"] == "succeeded"
    deliver_payment_events()
    assert Donation.objects.count() == 1


def test_scheduled_check_finds_missed_payments(api, stripe_api):
    payment = start(api)
    pay(stripe_api, payment)
    PaymentIntent.objects.update(created_at=timezone.now() - timedelta(hours=1))
    check_pending_payments()
    payment.refresh_from_db()
    assert payment.status == "succeeded"


def test_unpaid_or_expired_checkout_is_not_a_donation(api, stripe_api):
    payment = start(api)
    session = stripe_api[payment.provider_session_id]
    webhook({**session, "status": "complete"})  # Completed, but money still on its way
    payment.refresh_from_db()
    assert payment.status == "pending"

    webhook({**session, "status": "expired"}, kind="checkout.session.expired")
    payment.refresh_from_db()
    assert payment.status == "cancelled"
    assert PaymentOutboxEvent.objects.count() == 0


def test_forged_webhook_is_rejected(api, stripe_api):
    session = pay(stripe_api, start(api))
    assert webhook(session, secret="whsec_wrong").status_code == 400
    assert PaymentIntent.objects.get().status == "pending"
    assert WebhookEvent.objects.count() == 0


def test_wrong_amount_is_refused_and_kept_for_investigation(api, stripe_api):
    session = pay(stripe_api, start(api))
    assert webhook({**session, "amount_total": 100}, event_id="evt_x").status_code == 500
    event = WebhookEvent.objects.get()
    assert event.status == "failed" and "expected 25000" in event.last_error
    assert PaymentIntent.objects.get().status == "pending"

    assert webhook(session, event_id="evt_x").status_code == 200  # Stripe retries and it is now right
    assert WebhookEvent.objects.get().status == "processed"


def test_unrelated_events_are_ignored():
    assert webhook({"id": "cus_1"}, kind="customer.created").status_code == 200
    assert webhook({"id": "cs_other", "payment_status": "paid", "metadata": {}}).status_code == 200
    assert set(WebhookEvent.objects.values_list("status", flat=True)) == {"ignored"}


def test_dispute_is_recorded(api, stripe_api):
    payment = start(api)
    webhook(pay(stripe_api, payment))
    dispute = {
        "id": "dp_1", "payment_intent": f"pi_{payment.id}", "amount": 25000, "reason": "fraudulent",
        "status": "needs_response", "evidence_details": {"due_by": 1800000000},
    }
    webhook(dispute, kind="charge.dispute.created")
    webhook({**dispute, "status": "won"}, kind="charge.dispute.closed")
    saved = PaymentDispute.objects.get()
    assert (saved.status, saved.payment_intent_id) == ("won", payment.id)
    assert saved.evidence_due_by is not None


def test_failed_delivery_is_retried_then_parked(api, stripe_api, monkeypatch):
    webhook(pay(stripe_api, start(api)))

    def fail(payload):
        raise RuntimeError("donation database is down")

    monkeypatch.setattr("donation.services.record_online_donation", fail)
    deliver_payment_events()
    event = PaymentOutboxEvent.objects.get()
    assert (event.status, event.attempt_count) == ("pending", 1)
    assert event.available_at > timezone.now()

    PaymentOutboxEvent.objects.update(available_at=timezone.now(), attempt_count=MAX_ATTEMPTS - 1)
    deliver_payment_events()
    assert PaymentOutboxEvent.objects.get().status == "failed"


# --- Donor pages ---


def test_donors_see_only_their_own_gifts(api, donor, stripe_api):
    other = PortalUser.objects.create_user("other@example.com")
    UserRole.objects.create(user=other, role=DRPRole.DONOR)
    give(other, "999.00")
    payment = start(api)

    assert api.get("/api/v1/donations/").data["count"] == 0
    assert api.get("/api/v1/donations/summary/").data["total_cents"] == 0
    stranger = APIClient()
    stranger.force_authenticate(other)
    assert stranger.get(f"/api/v1/payments/{payment.id}/").status_code == 404


def test_summary_and_dashboard_totals(api, donor):
    this_year = timezone.localdate().year
    noon = lambda year: datetime(year, 1, 10, 17, tzinfo=tz.utc)
    give(donor, "100.00", noon(this_year), donate_to="ICCM", donation_type="Zakat")
    give(donor, "80.00", noon(this_year), donate_to="ICCM", donation_type="Fitrana",
         status="partially_refunded", refunded_amount=Decimal("30.00"))
    give(donor, "50.00", noon(this_year - 1), donate_to="Alfalah", donation_type="Zakat")
    give(donor, "500.00", noon(this_year), donate_to="Alfalah", status="refunded", refunded_amount=Decimal("500.00"))

    summary = api.get("/api/v1/donations/summary/").data
    assert (summary["total_cents"], summary["gifts"], summary["average_cents"]) == (20000, 3, 6667)
    assert [(y["year"], y["total_cents"]) for y in summary["by_year"]] == [(this_year, 15000), (this_year - 1, 5000)]
    assert [(o["donate_to"], o["total_cents"]) for o in summary["by_organization"]] == [("ICCM", 15000), ("Alfalah", 5000)]
    assert api.get("/api/v1/donations/summary/", {"year": this_year}).data["total_cents"] == 15000
    assert api.get("/api/v1/donations/", {"year": this_year - 1}).data["count"] == 1
    assert api.get("/api/v1/donations/", {"year": "abc"}).status_code == 400

    dashboard = api.get("/api/v1/dashboard/").data
    assert (dashboard["giving_current_year_cents"], dashboard["giving_prior_year_cents"]) == (15000, 5000)
    assert dashboard["causes"] == ["ICCM", "Alfalah"]
    assert [(i["donation_type"], i["total_cents"]) for i in dashboard["impact"]] == [("Zakat", 15000), ("Fitrana", 5000)]
    assert len(dashboard["recent_donations"]) == 4


def test_new_years_eve_gift_counts_in_the_canadian_year(api, donor):
    # 9 p.m. on December 31 in Toronto is already January 1 in UTC
    give(donor, "10.00", datetime(2026, 1, 1, 2, tzinfo=tz.utc))
    assert [y["year"] for y in api.get("/api/v1/donations/summary/").data["by_year"]] == [2025]
