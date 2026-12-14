"""
PayPal, for one-time gifts. The donor approves the payment at PayPal, and then DRP
must collect ("capture") the money. Approval alone moves nothing.
"""
import json
import threading
import time
from datetime import timedelta
from decimal import Decimal
from uuid import UUID

import requests
from django.conf import settings
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from payment.gateways.base import (
    Checkout,
    DisputeUpdate,
    GatewayError,
    GatewayNotConfigured,
    GatewayRefused,
    InvalidWebhook,
    LedgerLine,
    PaymentChanged,
    PaymentUpdate,
    PayoutUpdate,
    RefundUpdate,
    WebhookMessage,
)
from payment.models import PaymentIntent, PaymentRefund

Status = PaymentIntent.Status
TIMEOUT = 12  # Shorter than the web server's own 30 second limit
REFUND_STATUS = {
    "COMPLETED": PaymentRefund.Status.SUCCEEDED,
    "FAILED": PaymentRefund.Status.FAILED,
    "CANCELLED": PaymentRefund.Status.FAILED,
}
# Collecting the money will not work on another try either
DECLINED = {"INSTRUMENT_DECLINED", "TRANSACTION_REFUSED", "MAX_NUMBER_OF_PAYMENT_ATTEMPTS_EXCEEDED"}
SIGNATURE_HEADERS = {
    "auth_algo": "Paypal-Auth-Algo",
    "cert_url": "Paypal-Cert-Url",
    "transmission_id": "Paypal-Transmission-Id",
    "transmission_sig": "Paypal-Transmission-Sig",
    "transmission_time": "Paypal-Transmission-Time",
}


class PayPalRefused(GatewayRefused):
    def __init__(self, message, status, issue):
        super().__init__(message)
        self.status, self.issue = status, issue


def money(cents, currency):
    return {"currency_code": currency.upper(), "value": f"{Decimal(cents) / 100:.2f}"}


def cents(amount):
    return int((Decimal(amount["value"]) * 100).to_integral_value())


def own_id(value):
    """One of DRP's IDs. Other systems may use the same PayPal account."""
    try:
        return str(UUID(value or ""))
    except ValueError:
        return None


def link(obj, *names):
    return next((item["href"] for item in obj.get("links", []) if item["rel"] in names), "")


class PayPalGateway:
    label = "PayPal"
    ledger_delay = timedelta(hours=6)  # PayPal's ledger runs a few hours behind

    def __init__(self):
        self._token, self._token_for, self._token_expires = "", None, 0
        self._lock = threading.Lock()

    def is_configured(self):
        return bool(settings.PAYPAL_CLIENT_ID and settings.PAYPAL_CLIENT_SECRET)

    # --- Gifts ---

    def create_checkout(self, payment):
        donate_to = payment.metadata.get("donate_to")
        order = self._call("POST", "/v2/checkout/orders", key=f"checkout-{payment.id}", body={
            "intent": "CAPTURE",
            "purchase_units": [{
                "custom_id": str(payment.id),
                "description": f"Donation to {donate_to or 'ICNA'}"[:127],
                "amount": money(payment.amount, payment.currency),
            }],
            "payment_source": {"paypal": {"experience_context": {
                "user_action": "PAY_NOW",
                "shipping_preference": "NO_SHIPPING",
                # No bank transfers that take days to clear
                "payment_method_preference": "IMMEDIATE_PAYMENT_REQUIRED",
                "return_url": f"{settings.FRONTEND_URL}/portal/give/thank-you?payment={payment.id}",
                "cancel_url": f"{settings.FRONTEND_URL}/portal/give?cancelled=1",
            }}},
        })
        url = link(order, "payer-action", "approve")
        if not url:
            raise GatewayError("PayPal did not return a payment page.")
        return Checkout(session_id=order["id"], url=url)

    def fetch_update(self, payment):
        """The current state of a payment. If the donor has approved it, this also collects the money."""
        path = f"/v2/checkout/orders/{payment.provider_session_id}"
        try:
            order = self._call("GET", path)
        except PayPalRefused as exc:
            if exc.status == 404:  # PayPal forgets orders nobody approved
                return PaymentUpdate(payment_id=str(payment.id), status=Status.CANCELLED)
            raise
        if order["status"] == "APPROVED":
            try:
                order = self._call("POST", f"{path}/capture", key=f"capture-{payment.id}", body={})
            except PayPalRefused as exc:
                if exc.issue in DECLINED:
                    return PaymentUpdate(payment_id=str(payment.id), status=Status.FAILED)
                if exc.issue != "ORDER_ALREADY_CAPTURED":
                    raise
                order = self._call("GET", path)  # A webhook and the thank-you page can do this at the same time
        if order["status"] == "VOIDED":
            return PaymentUpdate(payment_id=str(payment.id), status=Status.CANCELLED)
        captures = [c for unit in order.get("purchase_units", []) for c in unit.get("payments", {}).get("captures", [])]
        if order["status"] != "COMPLETED" or not captures:
            return None  # Still waiting for the donor
        capture = captures[0]
        if capture["status"] in ("DECLINED", "FAILED"):
            return PaymentUpdate(payment_id=str(payment.id), status=Status.FAILED)
        if capture["status"] == "PENDING":
            return None  # PayPal is reviewing it
        return PaymentUpdate(
            payment_id=str(payment.id),
            status=Status.SUCCEEDED,  # Refunds are recorded separately
            provider_payment_id=capture["id"],
            amount=cents(capture["amount"]),
            currency=capture["amount"]["currency_code"].lower(),
        )

    # --- Refunds ---

    def create_refund(self, refund):
        """Safe to repeat: PayPal returns the same refund for the same key."""
        payment = refund.payment_intent
        result = self._call(
            "POST", f"/v2/payments/captures/{payment.provider_payment_id}/refund", key=f"refund-{refund.id}",
            body={"amount": money(refund.amount, payment.currency), "custom_id": str(refund.id)},
        )
        return self._refund_update(result, payment.provider_payment_id)

    def fetch_refund(self, refund):
        result = self._call("GET", f"/v2/payments/refunds/{refund.provider_refund_id}")
        return self._refund_update(result, refund.payment_intent.provider_payment_id)

    # --- Finance checks ---

    def list_disputes(self, since):
        # PayPal accepts at most 180 days
        since = max(since, timezone.now() - timedelta(days=179))
        url, disputes = "/v1/customer/disputes", []
        params = {"start_time": since.strftime("%Y-%m-%dT%H:%M:%S.000Z"), "page_size": 50}
        while url:
            page = self._call("GET", url, params=params)
            # The list leaves out which payment each dispute is about
            disputes += [self._fetch_dispute(d["dispute_id"]) for d in page.get("items", [])]
            url, params = link(page, "next"), None
        return [d for d in disputes if d]

    def list_ledger(self, since):
        """Every movement on ICNA's PayPal balance."""
        return [line for info in self._transactions(since) if (line := self._ledger_line(info))]

    def list_payouts(self, since):
        """Withdrawals to the bank. PayPal does not say which payments each one covers."""
        payouts = []
        for info in self._transactions(since):
            amount = cents(info["transaction_amount"])
            if info["transaction_event_code"].startswith("T04") and amount < 0:
                payouts.append(PayoutUpdate(
                    provider_payout_id=info["transaction_id"],
                    amount=-amount,
                    currency=info["transaction_amount"]["currency_code"].lower(),
                    status={"S": "paid", "P": "pending"}.get(info["transaction_status"], "failed"),
                    arrival_date=timezone.localdate(parse_datetime(info["transaction_initiation_date"])),
                    automatic=False,
                ))
        return payouts

    def dashboard_url(self, payment):
        return f"https://www.{self._domain()}/activity/payment/{payment.provider_payment_id}"

    # --- Webhooks ---

    def read_webhook(self, body, headers):
        if not settings.PAYPAL_WEBHOOK_ID:
            raise GatewayNotConfigured("PayPal webhook ID is not set.")
        proof = {name: headers.get(header, "") for name, header in SIGNATURE_HEADERS.items()}
        try:
            text = body.decode()
            event = json.loads(text)
            event_id, kind, resource = event["id"], event["event_type"], event["resource"]
        except (ValueError, KeyError, TypeError) as exc:
            raise InvalidWebhook("The message is not a PayPal event.") from exc
        if not all(proof.values()):
            raise InvalidWebhook("The signature is missing.")
        # The event is passed on exactly as it arrived, or its signature would no longer match
        question = json.dumps({**proof, "webhook_id": settings.PAYPAL_WEBHOOK_ID})
        try:
            answer = self._call(
                "POST", "/v1/notifications/verify-webhook-signature",
                data=f'{question[:-1]}, "webhook_event": {text}}}'.encode(),
            )
        except GatewayRefused as exc:
            raise InvalidWebhook(str(exc)) from exc
        if answer.get("verification_status") != "SUCCESS":
            raise InvalidWebhook("The signature is not valid.")
        return WebhookMessage(event_id=event_id, event_type=kind, update=self._read(kind, resource))

    def _read(self, kind, resource):
        if kind == "CHECKOUT.ORDER.APPROVED":
            units = resource.get("purchase_units") or [{}]
            payment_id = own_id(units[0].get("custom_id"))
            return PaymentChanged(payment_id) if payment_id else None
        if kind in ("PAYMENT.CAPTURE.COMPLETED", "PAYMENT.CAPTURE.DENIED", "PAYMENT.CAPTURE.DECLINED"):
            payment_id = own_id(resource.get("custom_id"))
            return PaymentChanged(payment_id) if payment_id else None
        if kind in ("PAYMENT.CAPTURE.REFUNDED", "PAYMENT.REFUND.PENDING", "PAYMENT.REFUND.FAILED"):
            return self._refund_update(resource, link(resource, "up").rsplit("/", 1)[-1])
        if kind.startswith("CUSTOMER.DISPUTE."):
            return self._fetch_dispute(resource["dispute_id"])  # Messages can arrive out of order
        return None

    # --- Reading PayPal's objects ---

    @staticmethod
    def _refund_update(refund, provider_payment_id):
        return RefundUpdate(
            provider_refund_id=refund["id"],
            provider_payment_id=provider_payment_id,
            amount=cents(refund["amount"]),
            status=REFUND_STATUS.get(refund["status"], PaymentRefund.Status.PENDING),
            refund_id=own_id(refund.get("custom_id")),
        )

    def _fetch_dispute(self, dispute_id):
        dispute = self._call("GET", f"/v1/customer/disputes/{dispute_id}")
        transactions = dispute.get("disputed_transactions") or []
        if not transactions:
            return None
        return DisputeUpdate(
            provider_dispute_id=dispute["dispute_id"],
            provider_payment_id=transactions[0].get("seller_transaction_id", ""),
            amount=cents(dispute["dispute_amount"]),
            reason=dispute.get("reason", "").lower(),
            status=self._dispute_status(dispute),
            evidence_due_by=parse_datetime(dispute.get("seller_response_due_date") or ""),
        )

    @staticmethod
    def _dispute_status(dispute):
        """In the words DRP uses for every gateway. An inquiry is a question; the money is not taken yet."""
        status = dispute["status"]
        inquiry = dispute.get("dispute_life_cycle_stage") == "INQUIRY"
        if status == "RESOLVED":
            outcome = (dispute.get("dispute_outcome") or {}).get("outcome_code")
            return "lost" if outcome in ("RESOLVED_BUYER_FAVOUR", "ACCEPTED") else "won"
        waiting_for_us = status == "WAITING_FOR_SELLER_RESPONSE" or (inquiry and status == "OPEN")
        return f"{'warning_' if inquiry else ''}{'needs_response' if waiting_for_us else 'under_review'}"

    def _transactions(self, since):
        """PayPal answers for at most 31 days at a time, and refuses periods that start too recently."""
        end = timezone.now()
        while end > since:
            start = max(since, end - timedelta(days=31))
            page, pages = 1, 1
            while page <= pages:
                answer = self._call("GET", "/v1/reporting/transactions", params={
                    "start_date": start.strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "end_date": end.strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "fields": "transaction_info", "page_size": 500, "page": page,
                })
                pages = answer.get("total_pages") or 1
                yield from (d["transaction_info"] for d in answer.get("transaction_details", []))
                page += 1
            end = start

    def _ledger_line(self, info):
        if info["transaction_status"] not in ("S", "V"):  # Pending and denied ones moved no money
            return None
        code, amount = info["transaction_event_code"], cents(info["transaction_amount"])
        currency = info["transaction_amount"]["currency_code"].lower()
        fee = -cents(info["fee_amount"]) if info.get("fee_amount") else 0
        occurred_at = parse_datetime(info["transaction_initiation_date"])
        line = LedgerLine(
            provider_transaction_id=info["transaction_id"],
            transaction_type=code,
            description=info.get("transaction_subject", "")[:255],
            amount=amount,
            fee=fee,
            net=amount - fee,
            currency=currency,
            occurred_at=occurred_at,
            available_on=timezone.localdate(occurred_at),
        )
        if code.startswith("T00") and amount > 0:
            line.kind, line.transaction_type = "payment", "payment"
            line.provider_payment_id = info["transaction_id"]
        elif code == "T1107" and amount < 0:
            line.kind, line.transaction_type = "refund", "refund"
            line.provider_payment_id = info.get("paypal_reference_id", "")
            line.refund = RefundUpdate(
                provider_refund_id=info["transaction_id"],
                provider_payment_id=line.provider_payment_id,
                amount=-amount,
                status=PaymentRefund.Status.SUCCEEDED,
                refund_id=own_id(info.get("custom_field")),
            )
        if line.kind != "other":
            line.source_amount, line.source_currency = abs(amount), currency
        return line

    # --- Talking to PayPal ---

    @staticmethod
    def _domain():
        return "paypal.com" if settings.PAYPAL_LIVE else "sandbox.paypal.com"

    def _call(self, method, path, *, body=None, data=None, params=None, key=None):
        url = path if path.startswith("https://") else f"https://api-m.{self._domain()}{path}"
        if not url.startswith(f"https://api-m.{self._domain()}/") and not url.startswith(f"https://api.{self._domain()}/"):
            raise GatewayError("PayPal sent an unexpected address.")  # Never send the token elsewhere
        headers = {"Content-Type": "application/json", "Prefer": "return=representation"}
        if key:
            headers["PayPal-Request-Id"] = key
        for attempt in (1, 2):
            headers["Authorization"] = f"Bearer {self._access_token(renew=attempt == 2)}"
            response = self._send(method, url, headers=headers, params=params, json=body, data=data)
            if response.status_code != 401:
                break
        if response.ok:
            return self._json(response)
        try:
            error = response.json()
            issue = ((error.get("details") or [{}])[0]).get("issue") or error.get("name", "")
            message = ((error.get("details") or [{}])[0]).get("description") or error.get("message", "")
        except (ValueError, AttributeError):
            issue, message = "", ""
        message = message or f"PayPal answered {response.status_code}."
        if response.status_code in (400, 403, 404, 422):
            raise PayPalRefused(message, response.status_code, issue)
        raise GatewayError(message)

    def _access_token(self, renew=False):
        if not self.is_configured():
            raise GatewayNotConfigured("PayPal keys are not set.")
        wanted = (settings.PAYPAL_CLIENT_ID, settings.PAYPAL_CLIENT_SECRET, settings.PAYPAL_LIVE)
        with self._lock:
            if renew or self._token_for != wanted or time.monotonic() > self._token_expires:
                response = self._send(
                    "POST", f"https://api-m.{self._domain()}/v1/oauth2/token",
                    auth=wanted[:2], data={"grant_type": "client_credentials"},
                )
                if not response.ok:
                    raise GatewayError(f"PayPal sign-in failed ({response.status_code}).")
                answer = self._json(response)
                self._token, self._token_for = answer["access_token"], wanted
                self._token_expires = time.monotonic() + answer["expires_in"] - 300
            return self._token

    @staticmethod
    def _send(method, url, **kwargs):
        try:
            return requests.request(method, url, timeout=TIMEOUT, **kwargs)
        except requests.RequestException as exc:
            raise GatewayError("PayPal could not be reached.") from exc

    @staticmethod
    def _json(response):
        try:
            return response.json()
        except ValueError as exc:
            raise GatewayError("PayPal sent an unreadable answer.") from exc
