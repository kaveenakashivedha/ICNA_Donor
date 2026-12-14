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
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    payment_intent = models.ForeignKey(PaymentIntent, on_delete=models.PROTECT, related_name="refunds")
    provider_refund_id = models.CharField(max_length=255, unique=True)
    amount = models.PositiveIntegerField()  # cents
    reason = models.CharField(max_length=100, blank=True)
    authorized_by_id = models.UUIDField()  # Finance Admin user ID
    idempotency_key = models.CharField(max_length=255, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        app_label = "payment"
        db_table = "payment_refunds"


class RecurringSchedule(models.Model):
    """Recurring payment schedule, such as a Stripe subscription."""

    class Status(models.TextChoices):
        ACTIVE = "active", "Active"
        PAUSED = "paused", "Paused"
        CANCELLED = "cancelled", "Cancelled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    donor_id = models.UUIDField(db_index=True)
    gateway = models.CharField(max_length=20, choices=Gateway.choices, default=Gateway.STRIPE)
    provider_subscription_id = models.CharField(max_length=255, unique=True)
    amount = models.PositiveIntegerField()  # cents
    currency = models.CharField(max_length=3, default="cad")
    frequency = models.CharField(
        max_length=20,
        choices=[("weekly", "Weekly"), ("monthly", "Monthly"), ("annually", "Annually")],
    )
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.ACTIVE)
    metadata = models.JSONField(default=dict)
    next_payment_date = models.DateField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        app_label = "payment"
        db_table = "recurring_schedules"


class PaymentDispute(models.Model):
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


class ReconciliationEntry(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    gateway = models.CharField(max_length=20, choices=Gateway.choices, default=Gateway.STRIPE)
    provider_payout_id = models.CharField(max_length=255)
    provider_transaction_id = models.CharField(max_length=255, unique=True)
    payment_intent = models.ForeignKey(PaymentIntent, on_delete=models.SET_NULL, null=True)
    amount = models.IntegerField()
    fee = models.IntegerField(default=0)
    net = models.IntegerField()
    currency = models.CharField(max_length=3)
    transaction_type = models.CharField(max_length=50)
    available_on = models.DateField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        app_label = "payment"
        db_table = "reconciliation_entries"


class PaymentOutboxEvent(AbstractOutboxEvent):
    """Events committed together with payment data, e.g. RefundCompleted."""

    class Meta(AbstractOutboxEvent.Meta):
        app_label = "payment"
        db_table = "payment_outbox_events"
