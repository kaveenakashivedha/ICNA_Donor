import uuid

from django.db import models
from django.utils import timezone


class MessageTemplate(models.Model):
    """
    A Portal Administrator's own wording for an email. Without one, the standard
    wording in communication/catalog.py is used.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    key = models.CharField(max_length=50, unique=True)
    subject = models.CharField(max_length=200)
    body = models.TextField()  # Plain text with {{ variables }}
    updated_by_id = models.UUIDField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        app_label = "communication"
        ordering = ["key"]

    def __str__(self):
        return self.key


class MessageQueue(models.Model):
    """An email to send. Also the delivery history."""

    class MessageStatus(models.TextChoices):
        PENDING = "pending", "Waiting"
        SENDING = "sending", "Sending"
        SENT = "sent", "Sent"
        FAILED = "failed", "Failed"
        SKIPPED = "skipped", "Turned off by the recipient"
        # Email was not connected when this was written. It is never sent by itself later.
        NOT_SENT = "not_sent", "Saved, not sent"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    template_key = models.CharField(max_length=50)
    recipient_id = models.UUIDField(null=True, blank=True)  # core.PortalUser, if they have an account
    recipient_email = models.EmailField()
    recipient_name = models.CharField(max_length=255, blank=True)
    subject = models.CharField(max_length=255)
    body = models.TextField()  # Plain text. The HTML version is made from it when sending.

    # What the email is about, such as a donation ID
    trigger_id = models.CharField(max_length=255, blank=True)
    # The same event can never write the same email twice
    dedupe_key = models.CharField(max_length=255, unique=True)

    status = models.CharField(max_length=20, choices=MessageStatus.choices, default=MessageStatus.PENDING)
    # Lets Azure recognise a repeated request, so a lost answer never sends an email twice
    operation_id = models.UUIDField(default=uuid.uuid4)
    attempt_count = models.PositiveSmallIntegerField(default=0)
    last_error = models.TextField(blank=True)
    available_at = models.DateTimeField(default=timezone.now)  # Earliest time for the next attempt
    sent_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        app_label = "communication"
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["status", "available_at"]),
            models.Index(fields=["recipient_id", "created_at"]),
        ]

    def __str__(self):
        return f"{self.template_key} ({self.status})"


class DeliveryAttempt(models.Model):
    """One try at sending an email."""

    class AttemptResult(models.TextChoices):
        SUCCESS = "success", "Success"
        FAILURE = "failure", "Failure"
        THROTTLED = "throttled", "Throttled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    message = models.ForeignKey(MessageQueue, on_delete=models.CASCADE, related_name="attempts")
    result = models.CharField(max_length=20, choices=AttemptResult.choices)
    error_detail = models.TextField(blank=True)
    attempted_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        app_label = "communication"
        ordering = ["-attempted_at"]

    def __str__(self):
        return self.result
