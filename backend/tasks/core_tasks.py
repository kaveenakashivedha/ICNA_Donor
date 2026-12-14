from celery import shared_task


@shared_task
def deliver_core_events():
    """Write the emails about volunteer shifts."""
    from core.models import OutboxEvent
    from core.notices import HANDLERS
    from drp.outbox import deliver_events

    while deliver_events(OutboxEvent, HANDLERS) == 100:
        pass


@shared_task
def remind_volunteers():
    from core.volunteering import remind

    remind()
