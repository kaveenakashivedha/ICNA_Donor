"""Sends requests, errors, logs and database timings to Azure Monitor, when it is set up."""

import logging
import os

logger = logging.getLogger(__name__)


def start(role: str) -> None:
    """Call once in each process. role names the process in Azure: api or worker."""
    if not os.environ.get("APPLICATIONINSIGHTS_CONNECTION_STRING"):
        return
    os.environ.setdefault("OTEL_SERVICE_NAME", f"drp-{role}")
    # Azure's health checks run every few seconds and would bury real requests
    os.environ.setdefault("OTEL_PYTHON_DJANGO_EXCLUDED_URLS", "health")
    from azure.monitor.opentelemetry import configure_azure_monitor

    configure_azure_monitor(logger_name="", enable_live_metrics=False)
    logger.info("Azure Monitor is on for %s", role)
