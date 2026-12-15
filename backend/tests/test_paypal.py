import json
import uuid
from datetime import timedelta

import pytest
import requests
from django.utils import timezone
from rest_framework.test import APIClient

from core.models import DRPRole, PortalUser, UserRole
from donation.models import Donation
from payment.gateways import GatewayError, configured_gateways, get_gateway
from payment.models import PaymentDispute, PaymentIntent, PaymentRefund, Payout, ReconciliationEntry, WebhookEvent
from payment.reconciliation import open_run, run
from tasks.payment_tasks import check_pending_payments, check_pending_refunds, deliver_payment_events

pytestmark = pytest.mark.django_db(databases=["default", "donation", "payment"])
API, HOOK = "/api/v1/payments", "/api/v1/payments/webhook/paypal/"
BASE = "https://api-m.sandbox.paypal.com"
SIGNATURE = {
    "HTTP_PAYPAL_AUTH_ALGO": "SHA256withRSA", "HTTP_PAYPAL_CERT_URL": f"{BASE}/cert", "HTTP_PAYPAL_TRANSMISSION_ID": "t1",
    "HTTP_PAYPAL_TRANSMISSION_SIG": "good", "HTTP_PAYPAL_TRANSMISSION_TIME": "2026-12-14T10:00:00Z",
}


class Answer:
    def __init__(self, status, body):
        self.status_code, self.body, self.ok = status, body, status < 400

    def json(self):
        return json.loads(json.dumps(self.body))


def refusal(issue, status=422):
    return Answer(status, {"name": "UNPROCESSABLE_ENTITY", "message": "No.", "details": [{"issue": issue, "description": issue}]})


class FakePayPal:
    """Stands in for PayPal's servers. Orders, refunds and the ledger behave as PayPal documents them."""

    def __init__(self):
        self.orders, self.refunds, self.keys, self.disputes, self.ledger, self.log = {}, {}, {}, {}, [], []
        self.capture_status, self.capture_error, self.lose_answer, self.tokens = "COMPLETED", None, None, 0

    def request(self, method, url, timeout, headers=None, json=None, data=None, params=None, auth=None):
        path = url.removeprefix(BASE)
        self.log.append((method, path, json or data or params))
        if path == "/v1/oauth2/token":
            assert auth == ("id", "secret")
            self.tokens += 1
            return Answer(200, {"access_token": f"token-{self.tokens}", "expires_in": 32000})
        if headers["Authorization"] != f"Bearer token-{self.tokens}":
            return Answer(401, {"error": "invalid_token"})
        key = headers.get("PayPal-Request-Id")
        if key and key in self.keys:
            return self.keys[key]
        answer = self.answer(method, path, json, data, params)
        if key and answer.ok:
            self.keys[key] = answer
        if self.lose_answer and self.lose_answer in path:
            self.lose_answer = None
            raise requests.ConnectionError("lost")
        return answer

    def answer(self, method, path, body, data, params):
        parts = path.strip("/").split("/")
        if path == "/v2/checkout/orders":
            unit = body["purchase_units"][0]
            order_id = uuid.uuid4().hex[:17].upper()
            self.orders[order_id] = {
                "id": order_id, "status": "PAYER_ACTION_REQUIRED", "purchase_units": [unit],
                "links": [{"rel": "self", "href": path}, {"rel": "payer-action", "href": f"https://paypal.test/{order_id}"}],
            }
            return Answer(200, self.orders[order_id])
        if path.startswith("/v2/checkout/orders/"):
            order = self.orders.get(parts[3])
            if not order:
                return refusal("INVALID_RESOURCE_ID", 404)
            if parts[-1] != "capture":
                return Answer(200, order)
            if order["status"] == "COMPLETED":
                return refusal("ORDER_ALREADY_CAPTURED")
            if order["status"] != "APPROVED":
                return refusal("ORDER_NOT_APPROVED")
            if self.capture_error:
                return refusal(self.capture_error)
            unit = order["purchase_units"][0]
            order["status"] = "COMPLETED"
            unit["payments"] = {"captures": [{
                "id": f"CAP{order['id'][:10]}", "status": self.capture_status,
                "amount": unit["amount"], "custom_id": unit["custom_id"],
            }]}
            return Answer(201, order)
        if parts[-1] == "refund":
            refund_id = f"REF{uuid.uuid4().hex[:10].upper()}"
            self.refunds[refund_id] = {
                "id": refund_id, "status": "COMPLETED", **body,
                "links": [{"rel": "up", "href": f"{BASE}/v2/payments/captures/{parts[3]}"}],
            }
            return Answer(201, self.refunds[refund_id])
        if path.startswith("/v2/payments/refunds/"):
            return Answer(200, self.refunds[parts[-1]])
        if path == "/v1/notifications/verify-webhook-signature":
            good = json.loads(data)["transmission_sig"] == "good"
            return Answer(200, {"verification_status": "SUCCESS" if good else "FAILURE"})
        if path == "/v1/customer/disputes":
            return Answer(200, {"items": [{"dispute_id": d} for d in self.disputes], "links": []})
        if path.startswith("/v1/customer/disputes/"):
            return Answer(200, self.disputes[parts[-1]])
        if path == "/v1/reporting/transactions":
            found = [t for t in self.ledger if params["start_date"] <= t["transaction_initiation_date"] < params["end_date"]]
            return Answer(200, {"transaction_details": [{"transaction_info": t} for t in found], "total_pages": 1})
        raise AssertionError(f"PayPal has no {method} {path}")


@pytest.fixture(autouse=True)
def paypal(settings, monkeypatch):
    settings.PAYPAL_CLIENT_ID, settings.PAYPAL_CLIENT_SECRET = "id", "secret"
    settings.PAYPAL_WEBHOOK_ID, settings.PAYPAL_LIVE = "WH1", False
    settings.STRIPE_SECRET_KEY = ""
    fake = FakePayPal()
    monkeypatch.setattr("payment.gateways.paypal_gateway.requests.request", fake.request)
    monkeypatch.setattr("payment.services._deliver_soon", lambda: None)
    monkeypatch.setattr(get_gateway("paypal"), "_token_for", None)  # Sign in afresh
    return fake


def person(address, role):
    user = PortalUser.objects.create_user(address, first_name="Amina", last_name="Yusuf")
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


def start(donor, **changes):
    data = {"amount": 2550, "donate_to": "ICNA Relief", "gateway": "paypal", **changes}
    response = donor.post(f"{API}/checkout-session/", data, format="json")
    assert response.status_code == 201, response.data
    assert response.data["checkout_url"].startswith("https://paypal.test/")
    return PaymentIntent.objects.get(id=response.data["payment_id"])


def approve(paypal, payment):
    paypal.orders[payment.provider_session_id]["status"] = "APPROVED"
    return paypal.orders[payment.provider_session_id]


def status(donor, payment):
    return donor.get(f"{API}/{payment.id}/").data["status"]


def pay(donor, paypal, **changes):
    payment = start(donor, **changes)
    approve(paypal, payment)
    assert status(donor, payment) == "succeeded"
    deliver_payment_events()
    payment.refresh_from_db()
    return payment


def webhook(kind, resource, event_id=None, **headers):
    body = json.dumps({"id": event_id or uuid.uuid4().hex, "event_type": kind, "resource": resource})
    return APIClient().post(HOOK, body, content_type="application/json", **{**SIGNATURE, **headers})


def ask_refund(finance, payment, amount):
    return finance.post(f"{API}/refunds/", {
        "payment_id": str(payment.id), "amount": amount, "reason": "donor_request", "idempotency_key": str(uuid.uuid4()),
    }, format="json")


# --- Paying ---


def test_approved_payment_is_collected_and_recorded_exactly_once(donor, paypal):
    payment = start(donor)
    assert status(donor, payment) == "pending"  # Nothing is collected before the donor approves
    order = approve(paypal, payment)
    assert webhook("CHECKOUT.ORDER.APPROVED", order, "e1").status_code == 200
    assert webhook("CHECKOUT.ORDER.APPROVED", order, "e1").status_code == 200
    capture = order["purchase_units"][0]["payments"]["captures"][0]
    assert webhook("PAYMENT.CAPTURE.COMPLETED", capture, "e2").status_code == 200
    assert status(donor, payment) == "succeeded"
    deliver_payment_events()
    deliver_payment_events()

    gift = Donation.objects.get()
    assert (str(gift.amount), gift.currency, gift.donate_to) == ("25.50", "CAD", "ICNA Relief")
    assert donor.get("/api/v1/donations/").data["count"] == 1
    assert len([1 for _, path, _ in paypal.log if path.endswith("/capture")]) == 1


def test_thank_you_page_collects_when_the_webhook_is_late(donor, paypal):
    payment = pay(donor, paypal)
    assert payment.provider_payment_id.startswith("CAP") and payment.gateway == "paypal"


def test_donor_who_closes_the_browser_after_approving_still_gives(donor, paypal):
    payment = start(donor)
    approve(paypal, payment)
    PaymentIntent.objects.update(created_at=timezone.now() - timedelta(minutes=20))
    check_pending_payments()
    payment.refresh_from_db()
    assert payment.status == "succeeded"


def test_lost_answer_while_collecting_does_not_charge_twice(donor, paypal):
    payment = start(donor)
    approve(paypal, payment)
    paypal.lose_answer = "/capture"
    assert status(donor, payment) == "pending"
    assert status(donor, payment) == "succeeded"


def test_declined_abandoned_and_reviewed_payments(donor, paypal):
    declined, abandoned, reviewed = start(donor), start(donor), start(donor)
    approve(paypal, declined), approve(paypal, reviewed)
    paypal.capture_error = "INSTRUMENT_DECLINED"
    assert status(donor, declined) == "failed"
    del paypal.orders[abandoned.provider_session_id]  # PayPal forgets unapproved orders
    assert status(donor, abandoned) == "cancelled"

    paypal.capture_error, paypal.capture_status = None, "PENDING"
    assert status(donor, reviewed) == "pending"
    capture = paypal.orders[reviewed.provider_session_id]["purchase_units"][0]["payments"]["captures"][0]
    capture["status"] = "COMPLETED"
    webhook("PAYMENT.CAPTURE.COMPLETED", capture)
    assert status(donor, reviewed) == "succeeded"


def test_wrong_amount_is_never_recorded(donor, paypal):
    payment = start(donor)
    approve(paypal, payment)["purchase_units"][0]["amount"]["value"] = "1.00"
    assert status(donor, payment) == "pending"
    assert Donation.objects.count() == 0


def test_choices_follow_what_is_set_up(donor, settings):
    def methods():
        return donor.get(f"{API}/methods/").data["results"]

    # Every service is listed, so donors see what is coming, but only those set up can be chosen
    assert [m["name"] for m in methods()] == ["Stripe", "PayPal", "Moneris", "Zeffy"]
    assert [m["id"] for m in methods() if m["available"]] == ["paypal"]
    assert [m["id"] for m in methods() if m["recurring"]] == ["stripe"]
    settings.STRIPE_SECRET_KEY = "sk_test_x"
    assert [m["id"] for m in methods() if m["available"]] == ["stripe", "paypal"]
    settings.PAYPAL_CLIENT_SECRET = ""
    assert configured_gateways() == ["stripe"]
    refused = donor.post(f"{API}/checkout-session/", {"amount": 500, "gateway": "paypal"}, format="json")
    assert refused.status_code == 503 and "not set up" in refused.data["error"]["detail"]
    assert donor.post(f"{API}/checkout-session/", {"amount": 500, "gateway": "cash"}, format="json").status_code == 400


def test_expired_sign_in_is_renewed(donor, paypal):
    start(donor)
    paypal.tokens += 1  # PayPal no longer accepts the old token
    start(donor)


# --- Webhooks ---


def test_unverified_messages_change_nothing(donor, paypal, settings):
    payment = start(donor)
    order = approve(paypal, payment)
    assert webhook("CHECKOUT.ORDER.APPROVED", order, HTTP_PAYPAL_TRANSMISSION_SIG="forged").status_code == 400
    assert webhook("CHECKOUT.ORDER.APPROVED", order, HTTP_PAYPAL_TRANSMISSION_SIG="").status_code == 400
    assert APIClient().post(HOOK, "[]", content_type="application/json", **SIGNATURE).status_code == 400
    settings.PAYPAL_WEBHOOK_ID = ""
    assert webhook("CHECKOUT.ORDER.APPROVED", order).status_code == 503
    payment.refresh_from_db()
    assert payment.status == "pending" and not WebhookEvent.objects.exists()


def test_message_is_asked_for_again_when_paypal_does_not_answer(donor, paypal):
    payment = start(donor)
    order = approve(paypal, payment)
    paypal.lose_answer = "/capture"
    assert webhook("CHECKOUT.ORDER.APPROVED", order, "e1").status_code == 500
    assert webhook("CHECKOUT.ORDER.APPROVED", order, "e1").status_code == 200
    payment.refresh_from_db()
    assert payment.status == "succeeded"


def test_payments_from_other_systems_are_ignored():
    assert webhook("PAYMENT.CAPTURE.COMPLETED", {"id": "X", "custom_id": "shop-42"}).status_code == 200
    assert webhook("PAYMENT.CAPTURE.COMPLETED", {"id": "X", "custom_id": str(uuid.uuid4())}).status_code == 200
    assert webhook("BILLING.PLAN.CREATED", {}).status_code == 200


# --- Refunds and disputes ---


def test_refund_reaches_the_donation(donor, finance, paypal):
    payment = pay(donor, paypal)
    refund = ask_refund(finance, payment, 550).data
    assert refund["status"] == "succeeded"
    # PayPal also reports it
    webhook("PAYMENT.CAPTURE.REFUNDED", next(iter(paypal.refunds.values())))
    deliver_payment_events()
    assert PaymentRefund.objects.count() == 1
    assert Donation.objects.get().status == "partially_refunded"
    assert finance.get(f"{API}/received/{payment.id}/").data["refundable_cents"] == 2000


def test_refund_with_a_lost_answer_is_sent_once(donor, finance, paypal):
    payment = pay(donor, paypal)
    paypal.lose_answer = "/refund"
    assert ask_refund(finance, payment, 2550).data["status"] == "pending"
    PaymentRefund.objects.update(created_at=timezone.now() - timedelta(minutes=5))
    check_pending_refunds()
    assert PaymentRefund.objects.get().status == "succeeded" and len(paypal.refunds) == 1


def test_refund_made_at_paypal_is_found(donor, paypal):
    payment = pay(donor, paypal)
    webhook("PAYMENT.CAPTURE.REFUNDED", {
        "id": "REFX", "status": "COMPLETED", "amount": {"currency_code": "CAD", "value": "25.50"},
        "custom_id": str(payment.id), "links": [{"rel": "up", "href": f"{BASE}/v2/payments/captures/{payment.provider_payment_id}"}],
    })
    payment.refresh_from_db()
    assert payment.status == "refunded" and PaymentRefund.objects.get().authorized_by_id is None


@pytest.mark.parametrize("stage, state, outcome, expected", [
    ("INQUIRY", "OPEN", None, "warning_needs_response"),
    ("INQUIRY", "WAITING_FOR_BUYER_RESPONSE", None, "warning_under_review"),
    ("CHARGEBACK", "WAITING_FOR_SELLER_RESPONSE", None, "needs_response"),
    ("CHARGEBACK", "UNDER_REVIEW", None, "under_review"),
    ("CHARGEBACK", "RESOLVED", "RESOLVED_BUYER_FAVOUR", "lost"),
    ("CHARGEBACK", "RESOLVED", "RESOLVED_SELLER_FAVOUR", "won"),
    ("CHARGEBACK", "RESOLVED", "CANCELED_BY_BUYER", "won"),
])
def test_dispute_is_shown_in_the_same_words_as_other_gateways(donor, finance, paypal, stage, state, outcome, expected):
    payment = pay(donor, paypal)
    paypal.disputes["PP-D-1"] = {
        "dispute_id": "PP-D-1", "status": state, "dispute_life_cycle_stage": stage, "reason": "UNAUTHORISED",
        "dispute_outcome": {"outcome_code": outcome}, "dispute_amount": {"currency_code": "CAD", "value": "25.50"},
        "disputed_transactions": [{"seller_transaction_id": payment.provider_payment_id}],
        "seller_response_due_date": "2026-12-30T10:00:00.000Z",
    }
    assert webhook("CUSTOMER.DISPUTE.UPDATED", {"dispute_id": "PP-D-1"}).status_code == 200
    deliver_payment_events()
    assert PaymentDispute.objects.get().status == expected
    held = expected in PaymentDispute.MONEY_HELD
    assert Donation.objects.get().status == ("disputed" if held else "confirmed")
    shown = finance.get(f"{API}/disputes/").data
    row = (shown["needs_action"] + shown["others"])[0]
    assert row["gateway"] == "PayPal" and row["gateway_url"].startswith("https://www.sandbox.paypal.com/")


# --- Reconciliation ---


def moved(code, value, transaction_id=None, fee=None, state="S", days=1, **extra):
    return {
        "transaction_id": transaction_id or uuid.uuid4().hex[:17], "transaction_event_code": code, "transaction_status": state,
        "transaction_amount": {"currency_code": "CAD", "value": value},
        "transaction_initiation_date": (timezone.now() - timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%SZ"),
        **({"fee_amount": {"currency_code": "CAD", "value": fee}} if fee else {}), **extra,
    }


def reconcile():
    result = open_run("paypal")
    run(result)
    assert result.status == "completed", result.last_error


def test_ledger_is_compared(donor, finance, paypal):
    payment = pay(donor, paypal)
    ask_refund(finance, payment, 550)
    refund = PaymentRefund.objects.get()
    PaymentIntent.objects.update(created_at=timezone.now() - timedelta(days=45))  # More than one 31-day period
    paypal.ledger = [
        moved("T0006", "25.50", payment.provider_payment_id, fee="-1.04", days=40),
        moved("T1107", "-5.50", refund.provider_refund_id, paypal_reference_id=payment.provider_payment_id),
        moved("T0400", "-18.96"),
        moved("T0006", "10.00", "FROMSHOP"),
        moved("T0006", "99.00", state="P"),
    ]
    reconcile()
    reconcile()
    lines = {e.provider_transaction_id: e for e in ReconciliationEntry.objects.all()}
    assert len(lines) == 4
    first = lines[payment.provider_payment_id]
    assert (first.match, first.amount, first.fee, first.net) == ("matched", 2550, 104, 2446)
    assert lines[refund.provider_refund_id].match == "matched"
    assert Payout.objects.get().amount == 1896

    data = finance.get(f"{API}/reconciliation/").data
    assert [(e["reference"], e["gateway"]) for e in data["exceptions"]] == [("FROMSHOP", "PayPal")]
    assert data["results"][0]["result"] == "manual" and data["missing_count"] == 0


def test_new_payments_are_not_called_missing_while_the_ledger_catches_up(donor, finance, paypal):
    payment = pay(donor, paypal)
    PaymentIntent.objects.update(confirmed_at=timezone.now() - timedelta(hours=3))
    reconcile()
    assert finance.get(f"{API}/reconciliation/").data["missing_count"] == 0
    PaymentIntent.objects.update(confirmed_at=timezone.now() - timedelta(hours=8))
    assert finance.get(f"{API}/reconciliation/").data["missing"][0]["id"] == str(payment.id)


def test_last_checked_waits_for_every_gateway(finance, settings):
    reconcile()
    assert finance.get(f"{API}/disputes/").data["last_checked"]
    settings.STRIPE_SECRET_KEY = "sk_test_x"
    assert finance.get(f"{API}/disputes/").data["last_checked"] is None


def test_the_sign_in_is_never_sent_to_another_address():
    with pytest.raises(GatewayError):
        get_gateway("paypal")._call("GET", "https://evil.test/next")
