import uuid
from django.db import models


class MessageTemplate(models.Model):
    """
    Reusable ACS Email templates managed by Portal Admins.
    Supports variable substitution via {{ variable_name }} syntax.
    """

    class TemplateType(models.TextChoices):
        DONATION_CONFIRMATION = "donation_confirmation", "Donation Confirmation"
        TAX_RECEIPT = "tax_receipt", "Tax Receipt"
        CAMPAIGN_LAUNCH = "campaign_launch", "Campaign Launch"
        VOLUNTEER_CONFIRMATION = "volunteer_confirmation", "Volunteer Confirmation"
        VOLUNTEER_REMINDER = "volunteer_reminder", "Volunteer Reminder"
        GENERAL = "general", "General"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=255, unique=True)
    template_type = models.CharField(max_length=50, choices=TemplateType.choices)
    subject = models.CharField(max_length=500)
    html_body = models.TextField()
    plain_text_body = models.TextField(blank=True)
    # JSON list of variable names expected in this template
    variables = models.JSONField(default=list)

    is_active = models.BooleanField(default=True)
    created_by_id = models.UUIDField()
    updated_by_id = models.UUIDField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        app_label = "communication"
        ordering = ["name"]

    def __str__(self):
        return self.name


class MessageQueue(models.Model):
    """
    Outbound email message queue. Celery workers process PENDING items and
    update status after ACS delivery response.
    """

    class MessageStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        SENDING = "sending", "Sending"
        SENT = "sent", "Sent"
        FAILED = "failed", "Failed"
        SKIPPED = "skipped", "Skipped"  # donor opted out

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    template = models.ForeignKey(
        MessageTemplate,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="queued_messages",
    )
    recipient_id = models.UUIDField(db_index=True)  # references core.PortalUser
    recipient_email = models.EmailField()
    recipient_name = models.CharField(max_length=255, blank=True)

    subject = models.CharField(max_length=500)
    html_body = models.TextField()
    plain_text_body = models.TextField(blank=True)

    # Context key that triggered this message (e.g., donation UUID)
    trigger_type = models.CharField(max_length=100, blank=True)
    trigger_id = models.CharField(max_length=255, blank=True)

    status = models.CharField(max_length=20, choices=MessageStatus.choices, default=MessageStatus.PENDING)
    # ACS message ID returned on successful submission
    acs_message_id = models.CharField(max_length=255, blank=True)
    attempt_count = models.PositiveSmallIntegerField(default=0)
    last_error = models.TextField(blank=True)

    scheduled_at = models.DateTimeField(null=True, blank=True)
    sent_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        app_label = "communication"
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["status", "created_at"]),
            models.Index(fields=["recipient_id", "created_at"]),
        ]

    def __str__(self):
        return f"Message {self.id} to {self.recipient_email} ({self.status})"


class DeliveryAttempt(models.Model):
    """
    Immutable log of each send attempt for a MessageQueue item.
    Provides audit trail and debugging info without mutating the queue record.
    """

    class AttemptResult(models.TextChoices):
        SUCCESS = "success", "Success"
        FAILURE = "failure", "Failure"
        THROTTLED = "throttled", "Throttled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    message = models.ForeignKey(MessageQueue, on_delete=models.CASCADE, related_name="attempts")

    result = models.CharField(max_length=20, choices=AttemptResult.choices)
    acs_message_id = models.CharField(max_length=255, blank=True)
    http_status_code = models.PositiveSmallIntegerField(null=True, blank=True)
    error_detail = models.TextField(blank=True)

    attempted_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        app_label = "communication"
        ordering = ["-attempted_at"]

    def __str__(self):
        return f"Attempt {self.id} → {self.result}"
