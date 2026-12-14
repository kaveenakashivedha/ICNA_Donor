import uuid
from datetime import date, datetime, timedelta, timezone as tz

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from core.models import AuditEvent, DRPRole, PortalUser, UserRole
from donation.models import Donation, DonationOutboxEvent, OfflineGiving
from payment import gateways
from payment.gateways import GatewayError, GatewayRefused
from payment.gateways.base import (
    CardReady, Checkout, DisputeUpdate, LedgerLine, PayoutUpdate, RefundUpdate, SchedulePayment, ScheduleChanged,
    ScheduleState, WebhookMessage,
)
from payment.gateways.stripe_gateway import StripeGateway
from payment.models import (
    PaymentDispute, PaymentIntent, PaymentRefund, Payout, ReconciliationEntry, ReconciliationRun, RecurringSchedule,
)
from payment.reconciliation import open_run, run
from payment.webhooks import process_webhook
from tasks.payment_tasks import check_pending_refunds, check_recurring_giving, deliver_payment_events

pytestmark = pytest.mark.django_db(databases=["default", "donation", "payment"])

API = "/api/v1/payments"
NOW = datetime(2026, 12, 1, 15, tzinfo=tz.utc)


class FakeGateway:
    """Behaves like a payment gateway, and counts what it was asked to do."""

    label, ledger_delay = "Card", timedelta(hours=1)

    def is_configured(self):
        return True

    def __init__(self):
        self.refunds, self.error, self.state = {}, None, None
        self.disputes, self.ledger, self.payouts, self.payout_lines, self.calls = [], [], [], {}, []

    def answer(self, name):
        self.calls.append(name)
        if self.error:
            raise self.error

    def create_refund(self, refund):
        self.answer("refund")
        if refund.id not in self.refunds:
            self.refunds[refund.id] = RefundUpdate(
                f"re_{uuid.uuid4().hex}", refund.payment_intent.provider_payment_id, refund.amount, "succeeded", str(refund.id)
            )
        return self.refunds[refund.id]

    def fetch_refund(self, refund):
        return RefundUpdate(refund.provider_refund_id, refund.payment_intent.provider_payment_id, refund.amount, "succeeded")

    def create_schedule_checkout(self, schedule):
        self.answer("checkout")
        return Checkout(f"cs_{schedule.id}", "https://pay.test/page")

    def fetch_schedule(self, schedule):
        return self.state

    def change_schedule_amount(self, schedule, amount):
        self.answer("amount")
        self.state.amount = amount

    def pause_schedule(self, schedule):
        self.answer("pause")
        self.state.status, self.state.next_payment_date = "paused", None

    def resume_schedule(self, schedule):
        self.answer("resume")
        self.state.status = "active"

    def cancel_schedule(self, schedule):
        self.answer("cancel")
        self.state.status, self.state.next_payment_date = "cancelled", None

    def create_card_checkout(self, schedule):
        return Checkout("cs_card", "https://pay.test/card")

    def use_new_card(self, schedule, session_id):
        self.answer("card")
        self.state.status = "active"

    def list_disputes(self, since):
        self.answer("disputes")
        return self.disputes

    def list_ledger(self, since):
        return self.ledger

    def list_payouts(self, since):
        return self.payouts

    def payout_ledger(self, payout_id):
        return self.payout_lines[payout_id]

    def dashboard_url(self, payment):
        return f"https://pay.test/{payment.provider_payment_id}"


@pytest.fixture(autouse=True)
def gateway(monkeypatch, settings):
    settings.PAYPAL_CLIENT_ID = ""  # Only the stand-in is in use
    fake = FakeGateway()
    monkeypatch.setitem(gateways.GATEWAYS, "stripe", fake)
    monkeypatch.setattr("payment.services._deliver_soon", lambda: None)
    return fake


def person(email, *roles):
    user = PortalUser.objects.create_user(email, first_name="Amina", last_name="Yusuf")
    for role in roles:
        UserRole.objects.create(user=user, role=role)
    client = APIClient()
    client.force_authenticate(user)
    client.user = user
    return client


@pytest.fixture
def donor():
    return person("donor@example.com", DRPRole.DONOR)


@pytest.fixture
def finance():
    return person("finance@example.com", DRPRole.FINANCE)


def paid(user, amount=10000, pi="pi_1"):
    """A payment that arrived and became a donation."""
    from payment.services import announce_payment
    from django.db import transaction

    with transaction.atomic(using="payment"):
        payment = PaymentIntent.objects.create(
            donor_id=user.id, donor_name="Amina Yusuf", donor_email=user.email, amount=amount, status="succeeded",
            provider_payment_id=pi, confirmed_at=NOW, metadata={"donate_to": "ICNA Relief"},
        )
        announce_payment(payment)
    deliver_payment_events()
    return payment


def refund(client, payment, amount, status=201, **changes):
    body = {
        "payment_id": str(payment.id), "amount": amount, "reason": "donor_request",
        "idempotency_key": str(uuid.uuid4()), **changes,
    }
    response = client.post(f"{API}/refunds/", body, format="json")
    assert response.status_code == status, response.data
    return response


# --- Refunds ---


def test_refund_updates_both_the_payment_and_the_donation(donor, finance):
    payment = paid(donor.user)
    assert refund(finance, payment, 3000).data["status"] == "succeeded"
    deliver_payment_events()
    payment.refresh_from_db()
    donation = Donation.objects.get()
    assert (payment.status, donation.status, str(donation.refunded_amount)) == ("partially_refunded", "partially_refunded", "30.00")
    assert donor.get("/api/v1/donations/summary/").data["total_cents"] == 7000

    refund(finance, payment, 7000)
    deliver_payment_events()
    payment.refresh_from_db(), donation.refresh_from_db()
    assert (payment.status, donation.status, donation.tax_status) == ("refunded", "refunded", "not_eligible")
    assert donor.get("/api/v1/donations/summary/").data["total_cents"] == 0
    assert AuditEvent.objects.filter(action="refund.requested").count() == 2
    assert DonationOutboxEvent.objects.filter(event_type="DonationChanged").count() == 2


def test_sending_the_same_refund_twice_refunds_once(donor, finance, gateway):
    payment, key = paid(donor.user), str(uuid.uuid4())
    first = refund(finance, payment, 4000, idempotency_key=key)
    again = refund(finance, payment, 4000, status=200, idempotency_key=key)
    assert first.data["id"] == again.data["id"]
    assert gateway.calls == ["refund"] and PaymentRefund.objects.count() == 1
    refund(finance, payment, 5000, status=409, idempotency_key=key)  # Same form, different amount


def test_cannot_refund_more_than_was_paid(donor, finance, gateway):
    payment = paid(donor.user)
    refund(finance, payment, 10001, status=409)
    refund(finance, payment, 6000)
    response = refund(finance, payment, 6000, status=409)
    assert "$40.00" in response.data["error"]["detail"]
    assert len(gateway.calls) == 1


def test_unanswered_refund_stays_pending_and_is_finished_later(donor, finance, gateway):
    payment = paid(donor.user)
    gateway.error = GatewayError("timeout")
    assert refund(finance, payment, 6000).data["status"] == "pending"
    gateway.error = None
    refund(finance, payment, 6000, status=409)  # The pending one still holds its amount

    PaymentRefund.objects.update(created_at=timezone.now() - timedelta(minutes=5))
    check_pending_refunds()
    deliver_payment_events()
    assert PaymentRefund.objects.get().status == "succeeded"
    assert str(Donation.objects.get().refunded_amount) == "60.00"


def test_refused_refund_fails_and_can_be_tried_again(donor, finance, gateway):
    payment = paid(donor.user)
    gateway.error = GatewayRefused("Insufficient funds")
    data = refund(finance, payment, 10000).data
    assert (data["status"], data["error"]) == ("failed", "Insufficient funds")
    gateway.error = None
    assert refund(finance, payment, 10000).data["status"] == "succeeded"


def test_refund_made_in_stripe_itself_reaches_the_donation(donor):
    payment = paid(donor.user)
    update = RefundUpdate("re_outside", "pi_1", 2500, "succeeded")
    for event in ("evt_1", "evt_1", "evt_2"):
        process_webhook("stripe", WebhookMessage(event, "refund.created", update))
    deliver_payment_events()
    assert PaymentRefund.objects.get().authorized_by_id is None
    assert str(Donation.objects.get(payment_intent_id=payment.id).refunded_amount) == "25.00"


def test_refund_that_fails_at_the_bank_restores_the_donation(donor, finance):
    payment = paid(donor.user)
    refund(finance, payment, 10000)
    deliver_payment_events()
    saved = PaymentRefund.objects.get()
    process_webhook("stripe", WebhookMessage("evt_f", "refund.failed", RefundUpdate(
        saved.provider_refund_id, "pi_1", 10000, "failed", str(saved.id), "expired or canceled card"
    )))
    deliver_payment_events()
    payment.refresh_from_db()
    donation = Donation.objects.get()
    assert (payment.status, donation.status, donation.tax_status) == ("succeeded", "confirmed", "eligible")


def test_refund_needs_an_explanation_and_another_person(donor, finance):
    payment = paid(donor.user)
    refund(finance, payment, 100, status=400, reason="other")
    refund(finance, payment, 100, status=400, reason="because")
    refund(finance, paid(finance.user, pi="pi_own"), 100, status=409)


# --- Disputes ---


def dispute(status, pi="pi_1"):
    return DisputeUpdate("dp_1", pi, 10000, "fraudulent", status, timezone.now() + timedelta(days=5))


def test_dispute_is_followed_until_it_is_won(donor, finance):
    payment = paid(donor.user)
    process_webhook("stripe", WebhookMessage("evt_1", "charge.dispute.created", dispute("needs_response")))
    deliver_payment_events()
    assert Donation.objects.get().status == "disputed"
    assert donor.get("/api/v1/donations/summary/").data["total_cents"] == 0
    urgent = finance.get(f"{API}/disputes/").data["needs_action"]
    assert urgent[0]["gateway_url"] == "https://pay.test/pi_1"
    refund(finance, payment, 100, status=409)  # The bank already has the money
    assert finance.get(f"{API}/received/").data["results"][0]["refundable_cents"] == 0

    process_webhook("stripe", WebhookMessage("evt_2", "charge.dispute.closed", dispute("won")))
    deliver_payment_events()
    assert Donation.objects.get().status == "confirmed"
    assert finance.get(f"{API}/disputes/").data["needs_action"] == []


def test_an_early_warning_does_not_change_the_donation(donor, finance):
    paid(donor.user)
    process_webhook("stripe", WebhookMessage("evt_1", "charge.dispute.created", dispute("warning_needs_response")))
    deliver_payment_events()
    assert Donation.objects.get().status == "confirmed"
    assert len(finance.get(f"{API}/disputes/").data["needs_action"]) == 1


# --- Recurring giving ---


def payment_on(day, pi, amount=2500):
    return SchedulePayment(pi, amount, "cad", datetime(2026, day.month, day.day, 15, tzinfo=tz.utc))


def start(donor, gateway, frequency="monthly"):
    response = donor.post(f"{API}/subscriptions/", {
        "amount": 2500, "frequency": frequency, "donate_to": "ICNA Relief", "donation_type": "Zakat",
    }, format="json")
    assert response.status_code == 201, response.data
    gateway.state = ScheduleState("active", "sub_1", 2500, date(2027, 1, 1), [payment_on(date(2026, 12, 1), "pi_a")])
    return response.data["schedule_id"]


def test_each_recurring_payment_becomes_one_donation(donor, gateway):
    schedule = start(donor, gateway)
    assert donor.get(f"{API}/subscriptions/").data["results"] == []  # Not until the donor has paid

    assert donor.get(f"{API}/subscriptions/{schedule}/").data["status"] == "active"
    process_webhook("stripe", WebhookMessage("evt_1", "invoice.paid", ScheduleChanged(schedule)))
    deliver_payment_events()
    assert Donation.objects.count() == 1

    gateway.state.payments.append(payment_on(date(2026, 12, 8), "pi_b"))
    process_webhook("stripe", WebhookMessage("evt_2", "invoice.paid", ScheduleChanged(schedule)))
    deliver_payment_events()
    donations = Donation.objects.order_by("donated_at")
    assert [(d.donation_type, d.donated_at.day) for d in donations] == [("Zakat", 1), ("Zakat", 8)]
    shown = donor.get(f"{API}/subscriptions/").data["results"][0]
    assert (shown["given_cents"], shown["next_payment_date"]) == (5000, date(2027, 1, 1))


def test_missed_webhooks_are_caught_up(donor, gateway):
    start(donor, gateway)
    RecurringSchedule.objects.update(created_at=timezone.now() - timedelta(hours=1))
    check_recurring_giving()
    deliver_payment_events()
    assert RecurringSchedule.objects.get().status == "active"
    assert Donation.objects.count() == 1


def test_donor_manages_a_recurring_gift(donor, gateway):
    schedule = start(donor, gateway)
    donor.get(f"{API}/subscriptions/{schedule}/")

    def change(status=200, **body):
        response = donor.patch(f"{API}/subscriptions/{schedule}/", body, format="json")
        assert response.status_code == status, response.data
        return response.data

    assert change(action="change_amount", amount=4000)["amount_cents"] == 4000
    change(status=400, action="change_amount")
    change(status=400, action="change_amount", amount=50)
    assert change(action="pause")["status"] == "paused"
    change(status=409, action="pause")
    assert change(action="resume")["status"] == "active"
    assert donor.get("/api/v1/dashboard/").data["recurring"] == {"active": 1, "monthly_cents": 4000}
    assert change(action="cancel")["cancelled_at"]
    change(status=409, action="resume")
    assert donor.get("/api/v1/dashboard/").data["recurring"]["active"] == 0


def test_new_card_after_a_failed_payment(donor, gateway):
    schedule = start(donor, gateway)
    gateway.state.status = "past_due"
    assert donor.get(f"{API}/subscriptions/{schedule}/").data["status"] == "past_due"
    url = f"{API}/subscriptions/{schedule}/card/"
    assert donor.post(url).data["checkout_url"] == "https://pay.test/card"
    assert donor.put(url, {"session_id": "cs_card"}, format="json").data["status"] == "active"
    process_webhook("stripe", WebhookMessage("evt_c", "checkout.session.completed", CardReady(schedule, "cs_card")))


def test_recurring_gifts_are_private(donor, finance, gateway):
    schedule = start(donor, gateway)
    donor.get(f"{API}/subscriptions/{schedule}/")
    other = person("other@example.com", DRPRole.DONOR)
    url = f"{API}/subscriptions/{schedule}/"
    assert other.get(url).status_code == 404
    assert other.patch(url, {"action": "cancel"}, format="json").status_code == 404
    assert other.post(f"{url}card/").status_code == 404

    listed = finance.get(f"{API}/recurring/?status=active").data
    assert listed["counts"]["active"] == 1 and listed["results"][0]["donor_email"] == "donor@example.com"
    assert finance.post(f"{API}/recurring/{schedule}/cancel/").data["status"] == "cancelled"
    assert AuditEvent.objects.filter(action="recurring.cancelled").count() == 1


# --- Reconciliation ---


def line(txn, pi="", amount=10000, kind="payment", **changes):
    return LedgerLine(**{
        "provider_transaction_id": txn, "transaction_type": "charge" if kind == "payment" else kind, "description": "",
        "amount": amount, "fee": 320, "net": amount - 320, "currency": "cad", "occurred_at": NOW,
        "available_on": date(2026, 12, 3), "kind": kind, "provider_payment_id": pi,
        "source_amount": amount if kind != "other" else None, "source_currency": "cad" if kind != "other" else "", **changes,
    })


def reconcile():
    result = open_run()
    run(result)
    assert result.status == "completed", result.last_error
    return result


def test_payout_that_matches_is_reconciled(donor, finance, gateway):
    paid(donor.user)
    gateway.ledger = [line("txn_1", "pi_1")]
    gateway.payouts = [PayoutUpdate("po_1", 9680, "cad", "paid", date(2026, 12, 4), True)]
    gateway.payout_lines = {"po_1": [line("txn_1", "pi_1")]}
    reconcile()
    reconcile()  # Nothing is duplicated
    data = finance.get(f"{API}/reconciliation/").data
    assert (data["exception_count"], data["missing_count"], data["waiting_count"]) == (0, 0, 0)
    assert data["results"][0]["result"] == "reconciled"
    assert (Payout.objects.count(), ReconciliationEntry.objects.count()) == (1, 1)


def test_differences_are_reported_and_explained(donor, finance, gateway):
    paid(donor.user, pi="pi_1"), paid(donor.user, pi="pi_2"), paid(donor.user, pi="pi_3")
    gateway.ledger = [line("txn_1", "pi_1", amount=9000), line("txn_2", "pi_2"), line("txn_x", "pi_unknown")]
    reconcile()
    data = finance.get(f"{API}/reconciliation/").data
    assert {e["reference"]: e["match"] for e in data["exceptions"]} == {"txn_1": "different", "txn_x": "unknown"}
    assert [p["reference"] for p in data["missing"]] == ["pi_3"]  # In DRP, but not at the gateway

    entry = next(e for e in data["exceptions"] if e["match"] == "unknown")
    url = f"{API}/reconciliation/{entry['id']}/resolve/"
    assert finance.post(url, {"note": ""}, format="json").status_code == 400
    finance.post(url, {"note": "Event ticket sold outside DRP"}, format="json")
    reconcile()  # Stays explained
    assert finance.get(f"{API}/reconciliation/").data["exception_count"] == 1


def test_comparison_finds_missed_refunds_and_disputes(donor, gateway):
    paid(donor.user)
    update = RefundUpdate("re_missed", "pi_1", 1000, "succeeded")
    gateway.ledger = [line("txn_1", "pi_1"), line("txn_r", "pi_1", amount=1000, kind="refund", refund=update)]
    reconcile()
    deliver_payment_events()
    assert Donation.objects.get().status == "partially_refunded"
    assert not ReconciliationEntry.objects.filter(match__in=ReconciliationEntry.EXCEPTIONS).exists()

    gateway.disputes = [dispute("needs_response")]
    reconcile()
    deliver_payment_events()
    assert Donation.objects.get().status == "disputed"


def test_failed_comparison_is_recorded_and_only_one_runs(gateway):
    first = open_run()
    assert open_run() is None
    gateway.error = GatewayError("down")
    run(first)
    assert ReconciliationRun.objects.get().status == "failed"
    assert open_run() is not None


# --- Access ---


@pytest.mark.parametrize("role", [DRPRole.DONOR, DRPRole.STAFF, DRPRole.VOLUNTEER_COORDINATOR, DRPRole.PORTAL_ADMIN])
def test_only_finance_can_use_finance_tools(donor, role):
    payment, other = paid(donor.user), person("other@example.com", role)
    for path in ("received/", f"received/{payment.id}/", "refunds/", "disputes/", "recurring/", "reconciliation/"):
        assert other.get(f"{API}/{path}").status_code == 403, path
    refund(other, payment, 100, status=403)
    assert other.post(f"{API}/reconciliation/").status_code == 403
    assert other.post(f"{API}/reconciliation/{payment.id}/resolve/", {"note": "x"}).status_code == 403
    assert other.post(f"{API}/recurring/{payment.id}/cancel/").status_code == 403
    assert other.get("/api/v1/donations/ledger/").status_code == 403


def test_donation_ledger_filters(donor, finance):
    paid(donor.user)
    data = finance.get("/api/v1/donations/ledger/?q=amina&status=confirmed&channel=online").data
    assert (data["count"], data["total_cents"]) == (1, 10000)
    assert finance.get("/api/v1/donations/ledger/?q=nobody").data["total_cents"] == 0
    assert finance.get("/api/v1/donations/ledger/?status=nonsense").status_code == 400


# --- Returning offline records to the donor ---


def test_returned_offline_gift_comes_back_after_the_donor_corrects_it(donor, finance):
    body = {"amount_cents": 5000, "received_date": "2026-01-05", "method": "cash"}
    record = donor.post("/api/v1/donations/offline/gifts/", body).data
    review, mine = f"/api/v1/donations/review/gifts/{record['id']}/", f"/api/v1/donations/offline/gifts/{record['id']}/"
    assert finance.post(f"{review}return/", {"note": ""}).status_code == 400
    assert finance.post(f"{review}return/", {"note": "Please attach proof"}).data["review_status"] == "returned"
    assert finance.post(f"{review}approve/", {"version": record["version"]}).status_code == 409
    assert finance.put(review, body).status_code == 409
    saved = donor.put(mine, {**body, "amount_cents": 4000}).data
    assert (saved["review_status"], saved["review_note"]) == ("pending", "Please attach proof")
    assert finance.post(f"{review}approve/", {"version": saved["version"]}).status_code == 200
    assert OfflineGiving.objects.get().donation.amount == 40


# --- Reading Stripe's own messages ---


@pytest.mark.parametrize("kind, body, expected", [
    ("invoice.paid", {"subscription_details": {"metadata": {"schedule_id": "ID"}}}, ScheduleChanged("ID")),
    ("invoice.payment_failed", {"parent": {"subscription_details": {"metadata": {"schedule_id": "ID"}}}}, ScheduleChanged("ID")),
    ("invoice.paid", {"parent": None}, None),
    ("customer.subscription.deleted", {"metadata": {"schedule_id": "ID"}}, ScheduleChanged("ID")),
    ("customer.subscription.updated", {"metadata": {"schedule_id": "from another system"}}, None),
    ("checkout.session.completed", {"id": "cs_1", "metadata": {"card_for_schedule": "ID"}}, CardReady("ID", "cs_1")),
    ("checkout.session.expired", {"id": "cs_1", "metadata": {"card_for_schedule": "ID"}}, None),
    ("refund.failed", {"id": "re_1", "payment_intent": "pi_1", "amount": 5, "status": "failed", "failure_reason": "lost_or_stolen_card"},
     RefundUpdate("re_1", "pi_1", 5, "failed", None, "lost or stolen card")),
    ("refund.created", {"id": "re_1", "payment_intent": None, "amount": 5, "status": "pending"}, RefundUpdate("re_1", "", 5, "pending")),
])
def test_stripe_messages_are_understood(kind, body, expected):
    own = str(uuid.uuid4())

    def fill(value):
        if isinstance(value, dict):
            return {k: fill(v) for k, v in value.items()}
        return own if value == "ID" else value

    if expected and getattr(expected, "schedule_id", None) == "ID":
        expected = type(expected)(own, *([expected.session_id] if isinstance(expected, CardReady) else []))
    assert StripeGateway()._read(kind, fill(body)) == expected
