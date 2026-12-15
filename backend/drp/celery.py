import os
from celery import Celery

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "drp.settings.development")

app = Celery("drp")
app.config_from_object("django.conf:settings", namespace="CELERY")
app.conf.imports = ("tasks.core_tasks", "tasks.payment_tasks", "tasks.donation_tasks", "tasks.communication_tasks")


from celery.signals import worker_process_init  # noqa: E402


@worker_process_init.connect
def start_telemetry(**_):
    from drp import telemetry

    telemetry.start("worker")
