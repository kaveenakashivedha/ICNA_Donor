from celery import shared_task


@shared_task
def send_waiting_emails():
    """Send new emails, and try failed ones again when their time comes."""
    from communication.services import send_waiting

    send_waiting()
