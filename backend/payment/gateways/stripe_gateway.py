from datetime import datetime, timezone

import stripe
from django.conf import settings

from payment.gateways.base import (
    Checkout,
    DisputeUpdate,
    GatewayError,
    GatewayNotConfigured,
    InvalidWebhook,
    PaymentUpdate,
    WebhookMessage,
)
from payment.models import PaymentIntent

# Shorter than the web server's own 30 second limit
stripe.default_http_client = stripe.RequestsClient(timeout=12)
stripe.max_network_retries = 1

Status = PaymentIntent.Status


class StripeGateway:
    def create_checkout(self, payment):
        """Create a Stripe-hosted payment page. Card details never reach DRP."""
        thank_you = f"{settings.FRONTEND_URL}/portal/give/thank-you?payment={payment.id}"
        reference = {"payment_id": str(payment.id)}
        try:
            session = stripe.checkout.Session.create(
                api_key=self._api_key(),
                idempotency_key=f"checkout-{payment.id}",
                mode="payment",
                submit_type="donate",
                payment_method_types=["card"],
                line_items=[{
                    "quantity": 1,
                    "price_data": {
                        "currency": payment.currency,
                        "unit_amount": payment.amount,
                        "product_data": {"name": self._description(payment)},
                    },
                }],
                customer_email=payment.donor_email or None,
                client_reference_id=str(payment.id),
                metadata=reference,
                payment_intent_data={"metadata": reference},
                success_url=thank_you,
                cancel_url=f"{settings.FRONTEND_URL}/portal/give?cancelled=1",
            )
        except stripe.StripeError as exc:
            raise GatewayError(str(exc)) from exc
        return Checkout(session_id=session.id, url=session.url)

    def fetch_update(self, payment):
        """Ask Stripe for the current state, in case its webhook has not arrived."""
        try:
            session = stripe.checkout.Session.retrieve(payment.provider_session_id, api_key=self._api_key())
        except stripe.StripeError as exc:
            raise GatewayError(str(exc)) from exc
        return self._session_update(session)

    def read_webhook(self, body, headers):
        secret = settings.STRIPE_WEBHOOK_SECRET
        if not secret or secret == "whsec_":
            raise GatewayNotConfigured("Stripe webhook secret is not set.")
        try:
            event = stripe.Webhook.construct_event(body, headers.get("Stripe-Signature", ""), secret)
        except (ValueError, stripe.SignatureVerificationError) as exc:
            raise InvalidWebhook(str(exc)) from exc

        kind, obj, update = event["type"], event["data"]["object"], None
        if kind in ("checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.expired"):
            update = self._session_update(obj)
        elif kind == "checkout.session.async_payment_failed" and self._payment_id(obj):
            update = PaymentUpdate(payment_id=self._payment_id(obj), status=Status.FAILED)
        elif kind in ("charge.dispute.created", "charge.dispute.updated", "charge.dispute.closed"):
            due = (obj.get("evidence_details") or {}).get("due_by")
            update = DisputeUpdate(
                provider_dispute_id=obj["id"],
                provider_payment_id=obj.get("payment_intent") or "",
                amount=obj["amount"],
                reason=obj.get("reason") or "",
                status=obj["status"],
                evidence_due_by=datetime.fromtimestamp(due, timezone.utc) if due else None,
            )
        return WebhookMessage(event_id=event["id"], event_type=kind, update=update)

    @staticmethod
    def _payment_id(session):
        return (session.get("metadata") or {}).get("payment_id")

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
    def _description(payment):
        donate_to = payment.metadata.get("donate_to")
        return f"Donation to {donate_to}" if donate_to else "Donation to ICNA"

    @staticmethod
    def _api_key():
        key = settings.STRIPE_SECRET_KEY
        if not key or key in ("sk_test_", "sk_live_"):  # Placeholder from .env.example
            raise GatewayNotConfigured("Stripe secret key is not set.")
        return key
