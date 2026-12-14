"""The Communication service's public interface. Writing an email never fails or delays the work it is about."""
import logging
import uuid
from datetime import timedelta

from celery import current_app
from django.db import transaction
from django.utils import timezone

from communication.catalog import CATALOG
from communication.models import DeliveryAttempt, MessageQueue, MessageTemplate
from communication.providers import SendRefused, SendThrottled, get_provider
from communication.rendering import render, to_html

logger = logging.getLogger(__name__)
Status = MessageQueue.MessageStatus
MAX_ATTEMPTS = 5


def wording(key):
    """(subject, body): the administrator's version, or the standard one."""
    own = MessageTemplate.objects.filter(key=key).first()
    source = own or CATALOG[key]
    return source.subject, source.body


def queue_email(key, contact, context, *, dedupe_key, trigger_id=""):
    """Write an email and send it soon. Repeating the call changes nothing."""
    if not contact.email:
        return None
    subject, body = render(*wording(key), context)
    with transaction.atomic():
        message, created = MessageQueue.objects.get_or_create(
            dedupe_key=f"{key}:{dedupe_key}:{contact.email}"[:255],
            defaults={
                "template_key": key,
                "recipient_id": contact.id or None,
                "recipient_email": contact.email,
                "recipient_name": contact.name,
                "subject": subject,
                "body": body,
                "trigger_id": str(trigger_id),
                "status": Status.SKIPPED if CATALOG[key].preference in contact.turned_off else Status.PENDING,
            },
        )
        if created and message.status == Status.PENDING:
            _send_soon()
    return message


def _send_soon():
    # If the queue is down this is only logged: the scheduled run sends the email later
    transaction.on_commit(lambda: current_app.send_task("tasks.communication_tasks.send_waiting_emails"), robust=True)


def send_waiting(limit=200):
    """Send every email that is due."""
    now = timezone.now()
    # A worker stopped in the middle of sending these
    MessageQueue.objects.filter(status=Status.SENDING, updated_at__lt=now - timedelta(minutes=10)).update(
        status=Status.PENDING
    )
    due = MessageQueue.objects.filter(status=Status.PENDING, available_at__lte=now).order_by("available_at")
    ids = list(due.values_list("id", flat=True)[:limit])
    if not ids:
        return
    provider = get_provider()
    for message_id in ids:
        if send(message_id, provider) is False:
            break  # Azure asked us to slow down


def send(message_id, provider):
    with transaction.atomic():
        message = MessageQueue.objects.select_for_update(skip_locked=True).filter(
            id=message_id, status=Status.PENDING
        ).first()
        if not message:
            return True  # Another worker has it
        if not provider:
            message.status = Status.NOT_SENT
            message.save()
            return True
        message.status = Status.SENDING
        message.save()

    result, error, keep_going = DeliveryAttempt.AttemptResult.SUCCESS, "", True
    try:
        provider.send(
            operation_id=message.operation_id, to=message.recipient_email, name=message.recipient_name,
            subject=message.subject, text=message.body, html=to_html(message.body),
        )
    except SendThrottled as exc:
        result, error, keep_going = DeliveryAttempt.AttemptResult.THROTTLED, str(exc), False
        message.status = Status.PENDING  # Does not count as a try
        message.available_at = timezone.now() + timedelta(seconds=exc.retry_after)
    except SendRefused as exc:
        result, error = DeliveryAttempt.AttemptResult.FAILURE, str(exc)
        message.status = Status.FAILED
        message.attempt_count += 1
        message.operation_id = uuid.uuid4()  # Azure would answer the old one with the same refusal
    except Exception as exc:
        logger.exception("Could not send email %s", message.id)
        result, error = DeliveryAttempt.AttemptResult.FAILURE, str(exc)
        message.attempt_count += 1
        message.status = Status.FAILED if message.attempt_count >= MAX_ATTEMPTS else Status.PENDING
        message.available_at = timezone.now() + timedelta(minutes=5 * 3 ** (message.attempt_count - 1))
    else:
        message.status, message.sent_at = Status.SENT, timezone.now()
        message.attempt_count += 1
    message.last_error = error[:2000]
    with transaction.atomic():
        message.save()
        DeliveryAttempt.objects.create(message=message, result=result, error_detail=error[:2000])
    return keep_going


@transaction.atomic
def retry(message_id):
    """Send a failed or saved email now. Returns None if it is not waiting for that."""
    message = MessageQueue.objects.select_for_update().get(id=message_id)
    if message.status not in (Status.FAILED, Status.NOT_SENT):
        return None
    message.status, message.attempt_count, message.available_at = Status.PENDING, 0, timezone.now()
    message.save()
    _send_soon()
    return message
