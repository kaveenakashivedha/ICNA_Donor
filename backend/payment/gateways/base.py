from dataclasses import dataclass, field
from datetime import date, datetime


class GatewayError(Exception):
    """The gateway refused a request or could not be reached."""


class GatewayNotConfigured(GatewayError):
    pass


class GatewayRefused(GatewayError):
    """A definite no. Any other GatewayError may have gone through, so ask again before assuming."""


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
class PaymentChanged:
    """Something happened to a payment we started. The details are read from the gateway."""

    payment_id: str


@dataclass
class DisputeUpdate:
    provider_dispute_id: str
    provider_payment_id: str
    amount: int
    reason: str
    status: str
    evidence_due_by: datetime | None


@dataclass
class RefundUpdate:
    provider_refund_id: str
    provider_payment_id: str
    amount: int
    status: str  # PaymentRefund.Status
    refund_id: str | None = None  # Our own ID, unless the refund was made at the gateway
    error: str = ""


@dataclass
class ScheduleChanged:
    """Something happened to a recurring gift. The details are read from the gateway."""

    schedule_id: str


@dataclass
class CardReady:
    """The donor entered a new card for a recurring gift."""

    schedule_id: str
    session_id: str


@dataclass
class SchedulePayment:
    provider_payment_id: str
    amount: int
    currency: str
    paid_at: datetime


@dataclass
class ScheduleState:
    status: str  # RecurringSchedule.Status
    provider_subscription_id: str | None = None
    amount: int | None = None
    next_payment_date: date | None = None
    payments: list[SchedulePayment] = field(default_factory=list)


@dataclass
class LedgerLine:
    provider_transaction_id: str
    transaction_type: str
    description: str
    amount: int
    fee: int
    net: int
    currency: str
    occurred_at: datetime
    available_on: date
    source_amount: int | None = None
    source_currency: str = ""
    kind: str = "other"  # payment, refund or other
    provider_payment_id: str = ""
    refund: RefundUpdate | None = None


@dataclass
class PayoutUpdate:
    provider_payout_id: str
    amount: int
    currency: str
    status: str
    arrival_date: date
    automatic: bool


@dataclass
class WebhookMessage:
    event_id: str
    event_type: str
    update: PaymentUpdate | PaymentChanged | DisputeUpdate | RefundUpdate | ScheduleChanged | CardReady | None  # None when DRP does not need the event
