import logging
import uuid
from datetime import timedelta

from celery import current_app
from django.core.serializers.json import DjangoJSONEncoder
from django.db import models, router, transaction
from django.utils import timezone

logger = logging.getLogger(__name__)

MAX_ATTEMPTS = 10


class AbstractOutboxEvent(models.Model):
    """
    Transactional outbox. Each service database has its own table, because an
    event can only commit atomically with business data in the same database.
    """

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        DELIVERED = "delivered", "Delivered"
        FAILED = "failed", "Failed"

    delivery_task = None  # Celery task that delivers these events straight away

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event_type = models.CharField(max_length=100)
    # ID of the record the event is about, so its history can be traced
    aggregate_id = models.CharField(max_length=255, blank=True, db_index=True)
    payload = models.JSONField(encoder=DjangoJSONEncoder)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    attempt_count = models.PositiveSmallIntegerField(default=0)
    last_error = models.TextField(blank=True)
    # Earliest time a worker may try (again) to deliver the event
    available_at = models.DateTimeField(default=timezone.now)
    created_at = models.DateTimeField(auto_now_add=True)
    delivered_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        abstract = True
        ordering = ["created_at"]
        indexes = [models.Index(fields=["status", "available_at"])]

    def __str__(self):
        return f"{self.event_type} ({self.status})"

    @classmethod
    def record(cls, event_type, payload, aggregate_id="", soon=True):
        """Store an event. Must run inside the transaction that changes the business data."""
        using = router.db_for_write(cls)
        if not transaction.get_connection(using).in_atomic_block:
            raise transaction.TransactionManagementError(
                f"{cls.__name__}.record() must be called inside transaction.atomic(using={using!r})"
            )
        if cls.delivery_task and soon:
            # If the queue is down this is only logged: the scheduled run delivers the event later
            transaction.on_commit(lambda: current_app.send_task(cls.delivery_task), using=using, robust=True)
        return cls.objects.create(event_type=event_type, payload=payload, aggregate_id=str(aggregate_id))


def deliver_events(model, handlers, limit=100):
    """
    Pass waiting events to their handlers: {event_type: function(payload)}.
    Handlers may see an event more than once, so they must be safe to repeat.
    The payload includes the event_id. Returns how many events were tried.
    """
    using = router.db_for_write(model)
    due = model.objects.filter(
        status=model.Status.PENDING, event_type__in=handlers, available_at__lte=timezone.now()
    )
    event_ids = list(due.values_list("id", flat=True)[:limit])
    for event_id in event_ids:
        with transaction.atomic(using=using):
            # Skip events another worker is already delivering
            event = due.select_for_update(skip_locked=True).filter(id=event_id).first()
            if not event:
                continue
            event.attempt_count += 1
            try:
                handlers[event.event_type]({**event.payload, "event_id": str(event.id)})
            except Exception as exc:
                logger.exception("Could not deliver %s %s", event.event_type, event.id)
                event.last_error = str(exc)[:2000]
                event.available_at = timezone.now() + timedelta(minutes=min(2**event.attempt_count, 60))
                if event.attempt_count >= MAX_ATTEMPTS:
                    event.status = model.Status.FAILED
            else:
                event.status = model.Status.DELIVERED
                event.delivered_at = timezone.now()
                event.last_error = ""
            event.save()
    return len(event_ids)
