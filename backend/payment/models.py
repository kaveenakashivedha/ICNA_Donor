import uuid
from django.db import models

from drp.outbox import AbstractOutboxEvent


class PaymentIntent(models.Model):
    """Mirrors Stripe PaymentIntent state. No raw card data stored."""

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        SUCCEEDED = "succeeded", "Succeeded"
        FAILED = "failed", "Failed"
        CANCELLED = "cancelled", "Cancelled"
        REFUNDED = "refunded", "Refunded"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    donor_id = models.UUIDField(db_index=True)
    stripe_payment_intent_id = models.CharField(max_length=255, unique=True)
    stripe_checkout_session_id = models.CharField(max_length=255, blank=True)
    amount = models.PositiveIntegerField()  # cents
    currency = models.CharField(max_length=3, default="cad")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    metadata = models.JSONField(default=dict)  # designation, campaign, org
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    confirmed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        app_label = "payment"
        db_table = "payment_intents"
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.stripe_payment_intent_id} ${self.amount / 100:.2f} {self.status}"


class PaymentRefund(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    payment_intent = models.ForeignKey(PaymentIntent, on_delete=models.PROTECT, related_name="refunds")
    stripe_refund_id = models.CharField(max_length=255, unique=True)
    amount = models.PositiveIntegerField()  # cents
    reason = models.CharField(max_length=100, blank=True)
    authorized_by_id = models.UUIDField()  # Finance Admin user ID
    idempotency_key = models.CharField(max_length=255, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        app_label = "payment"
        db_table = "payment_refunds"


class RecurringSchedule(models.Model):
    """Stripe subscription / recurring payment schedule."""

    class Status(models.TextChoices):
        ACTIVE = "active", "Active"
        PAUSED = "paused", "Paused"
        CANCELLED = "cancelled", "Cancelled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    donor_id = models.UUIDField(db_index=True)
    stripe_subscription_id = models.CharField(max_length=255, unique=True)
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
    stripe_dispute_id = models.CharField(max_length=255, unique=True)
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
    stripe_payout_id = models.CharField(max_length=255)
    stripe_balance_transaction_id = models.CharField(max_length=255, unique=True)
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
