import uuid
from django.db import models

from drp.outbox import AbstractOutboxEvent


class Gateway(models.TextChoices):
    STRIPE = "stripe", "Stripe"
    PAYPAL = "paypal", "PayPal"
    MONERIS = "moneris", "Moneris"
    ZEFFY = "zeffy", "Zeffy"


class PaymentIntent(models.Model):
    """One attempt to pay, through any gateway. No raw card data is ever stored."""

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        SUCCEEDED = "succeeded", "Succeeded"
        FAILED = "failed", "Failed"
        CANCELLED = "cancelled", "Cancelled"
        PARTIALLY_REFUNDED = "partially_refunded", "Partially refunded"
        REFUNDED = "refunded", "Refunded"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    donor_id = models.UUIDField(db_index=True)
    donor_name = models.CharField(max_length=255, blank=True)
    donor_email = models.EmailField(blank=True)

    gateway = models.CharField(max_length=20, choices=Gateway.choices, default=Gateway.STRIPE)
    # The gateway's own IDs. The payment ID is unknown until the donor pays.
    provider_payment_id = models.CharField(max_length=255, null=True, blank=True)
    provider_session_id = models.CharField(max_length=255, blank=True)

    amount = models.PositiveIntegerField()  # cents
    currency = models.CharField(max_length=3, default="cad")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    metadata = models.JSONField(default=dict)  # donate_to, donation_type, project, message
    # Set when this is one payment of a recurring gift
    schedule = models.ForeignKey(
        "RecurringSchedule", on_delete=models.PROTECT, null=True, blank=True, related_name="payments"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    confirmed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        app_label = "payment"
        db_table = "payment_intents"
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["status", "created_at"], name="payment_int_status_idx")]
        constraints = [
            models.UniqueConstraint(
                fields=["gateway", "provider_payment_id"], name="payment_unique_provider_payment"
            ),
            models.UniqueConstraint(
                fields=["gateway", "provider_session_id"],
                condition=~models.Q(provider_session_id=""),
                name="payment_unique_provider_session",
            ),
        ]

    def __str__(self):
        return f"{self.gateway} ${self.amount / 100:.2f} {self.status}"


class WebhookEvent(models.Model):
    """Every verified message from a gateway, so each is handled once and failures can be investigated."""

    class Status(models.TextChoices):
        RECEIVED = "received", "Received"
        PROCESSED = "processed", "Processed"
        IGNORED = "ignored", "Ignored"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    gateway = models.CharField(max_length=20, choices=Gateway.choices)
    event_id = models.CharField(max_length=255)
    event_type = models.CharField(max_length=100)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.RECEIVED)
    last_error = models.TextField(blank=True)
    received_at = models.DateTimeField(auto_now_add=True)
    processed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        app_label = "payment"
        db_table = "webhook_events"
        ordering = ["-received_at"]
        constraints = [
            models.UniqueConstraint(fields=["gateway", "event_id"], name="webhook_unique_event"),
        ]

    def __str__(self):
        return f"{self.gateway} {self.event_type} ({self.status})"


class PaymentRefund(models.Model):
    """
    Money returned to a donor. Saved before the gateway is asked, so a refund is
    never sent twice and never lost. Pending and completed refunds both use up
    the amount that can still be refunded.
    """

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        SUCCEEDED = "succeeded", "Succeeded"
        FAILED = "failed", "Failed"

    class Reason(models.TextChoices):
        DONOR_REQUEST = "donor_request", "Donor asked for it"
        DUPLICATE = "duplicate", "Duplicate payment"
        WRONG_AMOUNT = "wrong_amount", "Wrong amount"
        FRAUDULENT = "fraudulent", "Fraudulent payment"
        OTHER = "other", "Other"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    payment_intent = models.ForeignKey(PaymentIntent, on_delete=models.PROTECT, related_name="refunds")
    provider_refund_id = models.CharField(max_length=255, unique=True, null=True, blank=True)
    amount = models.PositiveIntegerField()  # cents
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    reason = models.CharField(max_length=100, choices=Reason.choices, blank=True)
    note = models.CharField(max_length=500, blank=True)
    last_error = models.CharField(max_length=500, blank=True)
    # Finance Admin user ID. Empty when the refund was made directly at the gateway.
    authorized_by_id = models.UUIDField(null=True, blank=True)
    idempotency_key = models.CharField(max_length=255, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        app_label = "payment"
        db_table = "payment_refunds"
        ordering = ["-created_at"]


class RecurringSchedule(models.Model):
    """Recurring payment schedule, such as a Stripe subscription."""

    class Frequency(models.TextChoices):
        WEEKLY = "weekly", "Weekly"
        MONTHLY = "monthly", "Monthly"
        ANNUALLY = "annually", "Annually"

    class Status(models.TextChoices):
        PENDING = "pending", "Waiting for the first payment"
        ACTIVE = "active", "Active"
        PAST_DUE = "past_due", "Payment failed"
        PAUSED = "paused", "Paused"
        CANCELLED = "cancelled", "Cancelled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    donor_id = models.UUIDField(db_index=True)
    gateway = models.CharField(max_length=20, choices=Gateway.choices, default=Gateway.STRIPE)
    # Unknown until the donor finishes the first checkout
    provider_subscription_id = models.CharField(max_length=255, unique=True, null=True, blank=True)
    provider_session_id = models.CharField(max_length=255, blank=True)
    donor_name = models.CharField(max_length=255, blank=True)
    donor_email = models.EmailField(blank=True)
    amount = models.PositiveIntegerField()  # cents
    currency = models.CharField(max_length=3, default="cad")
    frequency = models.CharField(max_length=20, choices=Frequency.choices)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    metadata = models.JSONField(default=dict)
    next_payment_date = models.DateField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        app_label = "payment"
        db_table = "recurring_schedules"
        ordering = ["-created_at"]


class PaymentDispute(models.Model):
    # The bank has taken the money back, for now or for good
    MONEY_HELD = ["needs_response", "under_review", "lost"]
    # Someone must act before the deadline
    NEEDS_ACTION = ["needs_response", "warning_needs_response"]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    payment_intent = models.ForeignKey(PaymentIntent, on_delete=models.PROTECT, related_name="disputes")
    provider_dispute_id = models.CharField(max_length=255, unique=True)
    amount = models.PositiveIntegerField()
    reason = models.CharField(max_length=100, blank=True)
    status = models.CharField(max_length=50)
    evidence_due_by = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        app_label = "payment"
        db_table = "payment_disputes"


class Payout(models.Model):
    """A transfer from the gateway to ICNA's bank account."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    gateway = models.CharField(max_length=20, choices=Gateway.choices, default=Gateway.STRIPE)
    provider_payout_id = models.CharField(max_length=255, unique=True)
    amount = models.IntegerField()  # cents
    currency = models.CharField(max_length=3)
    status = models.CharField(max_length=20)
    arrival_date = models.DateField()
    # Gateways cannot say which payments a manual payout covers
    automatic = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        app_label = "payment"
        db_table = "payouts"
        ordering = ["-arrival_date", "-created_at"]


class ReconciliationRun(models.Model):
    """One comparison of DRP's records with the gateway's."""

    class Status(models.TextChoices):
        RUNNING = "running", "Running"
        COMPLETED = "completed", "Completed"
        FAILED = "failed", "Failed"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    gateway = models.CharField(max_length=20, choices=Gateway.choices, default=Gateway.STRIPE)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.RUNNING)
    last_error = models.TextField(blank=True)
    started_at = models.DateTimeField(auto_now_add=True)
    finished_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        app_label = "payment"
        db_table = "reconciliation_runs"
        ordering = ["-started_at"]
        constraints = [
            models.UniqueConstraint(
                fields=["gateway"], condition=models.Q(status="running"), name="one_running_reconciliation"
            ),
        ]


class ReconciliationEntry(models.Model):
    """One line of the gateway's ledger, compared with DRP's payments and refunds."""

    class Match(models.TextChoices):
        MATCHED = "matched", "Matched"
        UNKNOWN = "unknown", "Not in DRP"
        DIFFERENT = "different", "Different amount"
        NOT_NEEDED = "not_needed", "No match needed"  # Such as fees and payouts
        RESOLVED = "resolved", "Resolved by Finance"

    EXCEPTIONS = [Match.UNKNOWN, Match.DIFFERENT]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    gateway = models.CharField(max_length=20, choices=Gateway.choices, default=Gateway.STRIPE)
    payout = models.ForeignKey(Payout, on_delete=models.SET_NULL, null=True, blank=True, related_name="entries")
    provider_transaction_id = models.CharField(max_length=255, unique=True)
    payment_intent = models.ForeignKey(
        PaymentIntent, on_delete=models.SET_NULL, null=True, related_name="ledger_entries"
    )
    # In the currency of ICNA's gateway balance
    amount = models.IntegerField()
    fee = models.IntegerField(default=0)
    net = models.IntegerField()
    currency = models.CharField(max_length=3)
    # What the donor was charged or refunded, which can be in another currency
    source_amount = models.IntegerField(null=True, blank=True)
    source_currency = models.CharField(max_length=3, blank=True)
    transaction_type = models.CharField(max_length=50)
    description = models.CharField(max_length=255, blank=True)
    match = models.CharField(max_length=20, choices=Match.choices, default=Match.NOT_NEEDED)
    resolution_note = models.CharField(max_length=500, blank=True)
    resolved_by_id = models.UUIDField(null=True, blank=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    occurred_at = models.DateTimeField()
    available_on = models.DateField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        app_label = "payment"
        db_table = "reconciliation_entries"
        ordering = ["-occurred_at"]
        indexes = [models.Index(fields=["match", "occurred_at"], name="ledger_match_idx")]


class PaymentOutboxEvent(AbstractOutboxEvent):
    """Events committed together with payment data, e.g. RefundCompleted."""

    class Meta(AbstractOutboxEvent.Meta):
        app_label = "payment"
        db_table = "payment_outbox_events"
