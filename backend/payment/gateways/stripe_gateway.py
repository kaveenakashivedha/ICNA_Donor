from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from uuid import UUID

import stripe
from django.conf import settings
from django.utils import timezone as django_timezone
from django.utils.text import slugify

from payment.gateways.base import (
    CardReady,
    Checkout,
    DisputeUpdate,
    GatewayError,
    GatewayNotConfigured,
    GatewayRefused,
    InvalidWebhook,
    LedgerLine,
    PaymentUpdate,
    PayoutUpdate,
    RefundUpdate,
    SchedulePayment,
    ScheduleChanged,
    ScheduleState,
    WebhookMessage,
)
from payment.models import PaymentIntent, PaymentRefund, RecurringSchedule

# Shorter than the web server's own 30 second limit
stripe.default_http_client = stripe.RequestsClient(timeout=12)
stripe.max_network_retries = 1

Status = PaymentIntent.Status
INTERVALS = {"weekly": "week", "monthly": "month", "annually": "year"}
REFUND_REASONS = {"donor_request": "requested_by_customer", "duplicate": "duplicate", "fraudulent": "fraudulent"}
REFUND_STATUS = {
    "succeeded": PaymentRefund.Status.SUCCEEDED,
    "failed": PaymentRefund.Status.FAILED,
    "canceled": PaymentRefund.Status.FAILED,
}


@contextmanager
def stripe_errors():
    try:
        yield
    except (stripe.InvalidRequestError, stripe.CardError) as exc:
        raise GatewayRefused(exc.user_message or str(exc)) from exc
    except stripe.StripeError as exc:
        raise GatewayError(str(exc)) from exc


def moment(seconds):
    return datetime.fromtimestamp(seconds, timezone.utc) if seconds else None


def local_date(seconds):
    return django_timezone.localdate(moment(seconds))


def id_of(value):
    """Stripe gives either an ID or, when asked, the whole object."""
    return (value if isinstance(value, str) else value["id"]) if value else ""


def own_id(obj, name):
    """One of DRP's IDs from an object's metadata. Other systems may use the same Stripe account."""
    try:
        return str(UUID((obj.get("metadata") or {})[name]))
    except (KeyError, ValueError):
        return None


class StripeGateway:
    label = "Card"
    ledger_delay = timedelta(hours=1)

    def is_configured(self):
        return settings.STRIPE_SECRET_KEY not in ("", "sk_test_", "sk_live_")  # Placeholders from .env.example

    # --- One-time gifts ---

    def create_checkout(self, payment):
        """Create a Stripe-hosted payment page. Card details never reach DRP."""
        thank_you = f"{settings.FRONTEND_URL}/portal/give/thank-you?payment={payment.id}"
        reference = {"payment_id": str(payment.id)}
        with stripe_errors():
            session = stripe.checkout.Session.create(
                api_key=self._api_key(),
                idempotency_key=f"checkout-{payment.id}",
                mode="payment",
                submit_type="donate",
                payment_method_types=["card"],
                line_items=[{"quantity": 1, "price_data": self._price(payment)}],
                customer_email=payment.donor_email or None,
                client_reference_id=str(payment.id),
                metadata=reference,
                payment_intent_data={"metadata": reference},
                success_url=thank_you,
                cancel_url=f"{settings.FRONTEND_URL}/portal/give?cancelled=1",
            )
        return Checkout(session_id=session.id, url=session.url)

    def fetch_update(self, payment):
        """Ask Stripe for the current state, in case its webhook has not arrived."""
        with stripe_errors():
            session = stripe.checkout.Session.retrieve(payment.provider_session_id, api_key=self._api_key())
        return self._session_update(session)

    # --- Recurring gifts ---

    def create_schedule_checkout(self, schedule):
        reference = {"schedule_id": str(schedule.id)}
        with stripe_errors():
            session = stripe.checkout.Session.create(
                api_key=self._api_key(),
                idempotency_key=f"schedule-{schedule.id}",
                mode="subscription",
                payment_method_types=["card"],
                line_items=[{"quantity": 1, "price_data": self._recurring_price(schedule, schedule.amount)}],
                customer_email=schedule.donor_email or None,
                client_reference_id=str(schedule.id),
                metadata=reference,
                subscription_data={"metadata": reference, "description": self._description(schedule)},
                success_url=f"{settings.FRONTEND_URL}/portal/recurring?started={schedule.id}",
                cancel_url=f"{settings.FRONTEND_URL}/portal/give?cancelled=1",
            )
        return Checkout(session_id=session.id, url=session.url)

    def fetch_schedule(self, schedule):
        """The current state of a recurring gift and its recent payments. None if it has not started."""
        key = self._api_key()
        subscription_id = schedule.provider_subscription_id
        with stripe_errors():
            if not subscription_id:
                session = stripe.checkout.Session.retrieve(schedule.provider_session_id, api_key=key)
                if session.get("status") == "expired":
                    return ScheduleState(status=RecurringSchedule.Status.CANCELLED)
                subscription_id = id_of(session.get("subscription"))
                if not subscription_id:
                    return None
            subscription = stripe.Subscription.retrieve(subscription_id, api_key=key)
            invoices = stripe.Invoice.list(subscription=subscription_id, status="paid", limit=20, api_key=key)
        status = self._schedule_status(subscription)
        return ScheduleState(
            status=status,
            provider_subscription_id=subscription_id,
            amount=subscription["items"]["data"][0]["price"]["unit_amount"],
            next_payment_date=(
                local_date(subscription["current_period_end"]) if status == RecurringSchedule.Status.ACTIVE else None
            ),
            payments=[
                SchedulePayment(
                    provider_payment_id=id_of(invoice["payment_intent"]),
                    amount=invoice["amount_paid"],
                    currency=invoice["currency"],
                    paid_at=moment(invoice["status_transitions"]["paid_at"]),
                )
                for invoice in reversed(invoices["data"])
                if invoice["amount_paid"] and invoice.get("payment_intent")
            ],
        )

    def change_schedule_amount(self, schedule, amount):
        """The new amount applies from the next payment."""
        key = self._api_key()
        with stripe_errors():
            item = stripe.Subscription.retrieve(schedule.provider_subscription_id, api_key=key)["items"]["data"][0]
            stripe.Subscription.modify(
                schedule.provider_subscription_id,
                api_key=key,
                proration_behavior="none",
                items=[{"id": item["id"], "price_data": self._recurring_price(schedule, amount)}],
            )

    def pause_schedule(self, schedule):
        self._modify(schedule, pause_collection={"behavior": "void"})

    def resume_schedule(self, schedule):
        self._modify(schedule, pause_collection="")

    def cancel_schedule(self, schedule):
        with stripe_errors():
            stripe.Subscription.cancel(schedule.provider_subscription_id, api_key=self._api_key())

    def create_card_checkout(self, schedule):
        """A Stripe page where the donor enters a new card for a recurring gift."""
        key = self._api_key()
        back = f"{settings.FRONTEND_URL}/portal/recurring"
        with stripe_errors():
            subscription = stripe.Subscription.retrieve(schedule.provider_subscription_id, api_key=key)
            session = stripe.checkout.Session.create(
                api_key=key,
                mode="setup",
                currency=schedule.currency,
                payment_method_types=["card"],
                customer=id_of(subscription["customer"]),
                metadata={"card_for_schedule": str(schedule.id)},
                success_url=f"{back}?card={schedule.id}&session={{CHECKOUT_SESSION_ID}}",
                cancel_url=back,
            )
        return Checkout(session_id=session.id, url=session.url)

    def use_new_card(self, schedule, session_id):
        """Switch to the card the donor entered, and retry a payment that failed. Safe to repeat."""
        key = self._api_key()
        with stripe_errors():
            session = stripe.checkout.Session.retrieve(session_id, expand=["setup_intent"], api_key=key)
            if own_id(session, "card_for_schedule") != str(schedule.id):
                raise GatewayRefused("This card was not entered for this recurring gift.")
            card = id_of((session.get("setup_intent") or {}).get("payment_method"))
            if session.get("status") != "complete" or not card:
                raise GatewayRefused("No new card was saved.")
            subscription = stripe.Subscription.modify(
                schedule.provider_subscription_id, default_payment_method=card, expand=["latest_invoice"], api_key=key
            )
            invoice = subscription.get("latest_invoice")
            if subscription["status"] in ("past_due", "unpaid") and invoice and invoice["status"] == "open":
                stripe.Invoice.pay(invoice["id"], payment_method=card, api_key=key)

    # --- Refunds ---

    def create_refund(self, refund):
        """Safe to repeat within a day: Stripe returns the same refund for the same key."""
        with stripe_errors():
            result = stripe.Refund.create(
                api_key=self._api_key(),
                idempotency_key=f"refund-{refund.id}",
                payment_intent=refund.payment_intent.provider_payment_id,
                amount=refund.amount,
                metadata={"refund_id": str(refund.id)},
                **({"reason": REFUND_REASONS[refund.reason]} if refund.reason in REFUND_REASONS else {}),
            )
        return self._refund_update(result)

    def fetch_refund(self, refund):
        with stripe_errors():
            return self._refund_update(stripe.Refund.retrieve(refund.provider_refund_id, api_key=self._api_key()))

    # --- Finance checks ---

    def list_disputes(self, since):
        with stripe_errors():
            disputes = stripe.Dispute.list(created={"gte": int(since.timestamp())}, limit=100, api_key=self._api_key())
            return [self._dispute_update(d) for d in disputes.auto_paging_iter()]

    def list_ledger(self, since):
        """Every movement on ICNA's Stripe balance."""
        with stripe_errors():
            lines = stripe.BalanceTransaction.list(
                created={"gte": int(since.timestamp())}, limit=100, expand=["data.source"], api_key=self._api_key()
            )
            return [self._ledger_line(line) for line in lines.auto_paging_iter()]

    def list_payouts(self, since):
        with stripe_errors():
            payouts = stripe.Payout.list(created={"gte": int(since.timestamp())}, limit=100, api_key=self._api_key())
            return [
                PayoutUpdate(
                    provider_payout_id=p["id"],
                    amount=p["amount"],
                    currency=p["currency"],
                    status=p["status"],
                    arrival_date=moment(p["arrival_date"]).date(),  # Stripe gives midnight UTC
                    automatic=p["automatic"],
                )
                for p in payouts.auto_paging_iter()
            ]

    def payout_ledger(self, provider_payout_id):
        """The movements that make up an automatic payout."""
        with stripe_errors():
            lines = stripe.BalanceTransaction.list(
                payout=provider_payout_id, limit=100, expand=["data.source"], api_key=self._api_key()
            )
            return [self._ledger_line(line) for line in lines.auto_paging_iter() if line["type"] != "payout"]

    def dashboard_url(self, payment):
        """Where Finance opens the payment in Stripe, for example to answer a dispute."""
        mode = "" if settings.STRIPE_SECRET_KEY.startswith(("sk_live_", "rk_live_")) else "test/"
        return f"https://dashboard.stripe.com/{mode}payments/{payment.provider_payment_id}"

    # --- Webhooks ---

    def read_webhook(self, body, headers):
        secret = settings.STRIPE_WEBHOOK_SECRET
        if not secret or secret == "whsec_":
            raise GatewayNotConfigured("Stripe webhook secret is not set.")
        try:
            event = stripe.Webhook.construct_event(body, headers.get("Stripe-Signature", ""), secret)
        except (ValueError, stripe.SignatureVerificationError) as exc:
            raise InvalidWebhook(str(exc)) from exc
        kind = event["type"]
        return WebhookMessage(event_id=event["id"], event_type=kind, update=self._read(kind, event["data"]["object"]))

    def _read(self, kind, obj):
        schedule_id = own_id(obj, "schedule_id")
        if kind.startswith("checkout.session."):
            if schedule_id:
                return ScheduleChanged(schedule_id)
            if own_id(obj, "card_for_schedule"):
                done = kind == "checkout.session.completed"
                return CardReady(own_id(obj, "card_for_schedule"), obj["id"]) if done else None
            if kind == "checkout.session.async_payment_failed" and self._payment_id(obj):
                return PaymentUpdate(payment_id=self._payment_id(obj), status=Status.FAILED)
            return self._session_update(obj)
        if kind.startswith("customer.subscription."):
            return ScheduleChanged(schedule_id) if schedule_id else None
        if kind in ("invoice.paid", "invoice.payment_failed"):
            # Newer Stripe API versions moved these details under "parent"
            details = obj.get("subscription_details") or (obj.get("parent") or {}).get("subscription_details") or {}
            schedule_id = own_id(details, "schedule_id")
            return ScheduleChanged(schedule_id) if schedule_id else None
        if kind in ("refund.created", "refund.updated", "refund.failed", "charge.refund.updated"):
            return self._refund_update(obj)
        if kind.startswith("charge.dispute."):
            return self._dispute_update(obj)
        return None

    # --- Reading Stripe's objects ---

    @staticmethod
    def _payment_id(session):
        return own_id(session, "payment_id")

    def _session_update(self, session):
        payment_id = self._payment_id(session)
        if not payment_id:
            return None  # Not started by DRP
        if session.get("payment_status") == "paid":
            return PaymentUpdate(
                payment_id=payment_id,
                status=Status.SUCCEEDED,
                provider_payment_id=session.get("payment_intent"),
                amount=session.get("amount_total"),
                currency=session.get("currency"),
            )
        if session.get("status") == "expired":
            return PaymentUpdate(payment_id=payment_id, status=Status.CANCELLED)
        return None  # Still waiting

    @staticmethod
    def _schedule_status(subscription):
        status = subscription["status"]
        if status in ("canceled", "incomplete_expired"):
            return RecurringSchedule.Status.CANCELLED
        if status == "incomplete":
            return RecurringSchedule.Status.PENDING
        if subscription.get("pause_collection"):
            return RecurringSchedule.Status.PAUSED
        if status in ("active", "trialing"):
            return RecurringSchedule.Status.ACTIVE
        return RecurringSchedule.Status.PAST_DUE

    @staticmethod
    def _refund_update(refund):
        return RefundUpdate(
            provider_refund_id=refund["id"],
            provider_payment_id=id_of(refund.get("payment_intent")),
            amount=refund["amount"],
            status=REFUND_STATUS.get(refund["status"], PaymentRefund.Status.PENDING),
            refund_id=own_id(refund, "refund_id"),
            error=(refund.get("failure_reason") or "").replace("_", " "),
        )

    @staticmethod
    def _dispute_update(dispute):
        return DisputeUpdate(
            provider_dispute_id=dispute["id"],
            provider_payment_id=id_of(dispute.get("payment_intent")),
            amount=dispute["amount"],
            reason=dispute.get("reason") or "",
            status=dispute["status"],
            evidence_due_by=moment((dispute.get("evidence_details") or {}).get("due_by")),
        )

    def _ledger_line(self, line):
        result = LedgerLine(
            provider_transaction_id=line["id"],
            transaction_type=line["type"],
            description=(line.get("description") or "")[:255],
            amount=line["amount"],
            fee=line["fee"],
            net=line["net"],
            currency=line["currency"],
            occurred_at=moment(line["created"]),
            available_on=moment(line["available_on"]).date(),
        )
        source = line.get("source")
        if line["type"] in ("charge", "payment", "refund", "payment_refund") and source and not isinstance(source, str):
            result.source_amount, result.source_currency = source["amount"], source["currency"]
            result.provider_payment_id = id_of(source.get("payment_intent"))
            result.kind = "payment"
            if source.get("object") == "refund":
                result.kind, result.refund = "refund", self._refund_update(source)
        return result

    # --- Helpers ---

    def _modify(self, schedule, **changes):
        with stripe_errors():
            stripe.Subscription.modify(schedule.provider_subscription_id, api_key=self._api_key(), **changes)

    def _price(self, gift):
        return {
            "currency": gift.currency,
            "unit_amount": gift.amount,
            "product_data": {"name": self._description(gift)},
        }

    def _recurring_price(self, schedule, amount):
        """
        Uses one lasting Stripe product for each organization. Stripe archives products
        made on the fly by a checkout, and then refuses to change the amount.
        """
        name = self._description(schedule)
        product = f"drp-{slugify(name)}"
        try:
            stripe.Product.create(id=product, name=name, api_key=self._api_key())
        except stripe.InvalidRequestError as exc:
            if exc.code != "resource_already_exists":
                raise
        return {
            "currency": schedule.currency,
            "product": product,
            "unit_amount": amount,
            "recurring": {"interval": INTERVALS[schedule.frequency]},
        }

    @staticmethod
    def _description(gift):
        donate_to = gift.metadata.get("donate_to")
        return f"Donation to {donate_to}" if donate_to else "Donation to ICNA"

    def _api_key(self):
        if not self.is_configured():
            raise GatewayNotConfigured("Stripe secret key is not set.")
        return settings.STRIPE_SECRET_KEY
