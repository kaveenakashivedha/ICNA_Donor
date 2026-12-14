from django.db import transaction
from django.utils import timezone

from payment.gateways.base import CardReady, DisputeUpdate, PaymentChanged, PaymentUpdate, RefundUpdate, ScheduleChanged
from payment.models import WebhookEvent
from payment.recurring import apply_new_card, refresh_schedule_by_id
from payment.refunds import apply_refund_update
from payment.services import apply_dispute_update, apply_payment_update, refresh_payment_by_id

HANDLERS = {
    PaymentUpdate: apply_payment_update,
    PaymentChanged: lambda gateway, update: refresh_payment_by_id(gateway, update.payment_id),
    DisputeUpdate: apply_dispute_update,
    RefundUpdate: apply_refund_update,
    ScheduleChanged: lambda gateway, update: refresh_schedule_by_id(gateway, update.schedule_id),
    CardReady: lambda gateway, update: apply_new_card(gateway, update.schedule_id, update.session_id),
}


def process_webhook(gateway, message):
    """Handle a verified gateway message once. Raises if it should be sent again."""
    key = {"gateway": gateway, "event_id": message.event_id}
    WebhookEvent.objects.get_or_create(**key, defaults={"event_type": message.event_type})
    try:
        with transaction.atomic(using="payment"):
            event = WebhookEvent.objects.select_for_update().get(**key)
            if event.status in (WebhookEvent.Status.PROCESSED, WebhookEvent.Status.IGNORED):
                return
            if message.update:
                HANDLERS[type(message.update)](gateway, message.update)
            event.status = WebhookEvent.Status.PROCESSED if message.update else WebhookEvent.Status.IGNORED
            event.processed_at = timezone.now()
            event.last_error = ""
            event.save()
    except Exception as exc:
        WebhookEvent.objects.filter(**key).update(status=WebhookEvent.Status.FAILED, last_error=str(exc)[:2000])
        raise
