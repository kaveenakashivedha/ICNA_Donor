from dataclasses import dataclass
from datetime import datetime


class GatewayError(Exception):
    """The gateway refused a request or could not be reached."""


class GatewayNotConfigured(GatewayError):
    pass


class InvalidWebhook(Exception):
    """The message did not come from the gateway."""


@dataclass
class Checkout:
    session_id: str
    url: str


@dataclass
class PaymentUpdate:
    """What a gateway says about a payment we started. `payment_id` is our own ID."""

    payment_id: str
    status: str  # PaymentIntent.Status
    provider_payment_id: str | None = None
    amount: int | None = None
    currency: str | None = None


@dataclass
class DisputeUpdate:
    provider_dispute_id: str
    provider_payment_id: str
    amount: int
    reason: str
    status: str
    evidence_due_by: datetime | None


@dataclass
class WebhookMessage:
    event_id: str
    event_type: str
    update: PaymentUpdate | DisputeUpdate | None  # None when DRP does not need the event
