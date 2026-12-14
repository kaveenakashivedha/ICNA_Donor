"""Sends one email through Azure Communication Services."""
from django.conf import settings

SEND_WAIT_SECONDS = 60


class SendRefused(Exception):
    """Azure will never accept this email, for example because the address is wrong."""


class SendThrottled(Exception):
    """Too many emails at once. Nothing was sent."""

    def __init__(self, retry_after):
        super().__init__("Azure asked us to slow down.")
        self.retry_after = retry_after


class SendUncertain(Exception):
    """No clear answer. Trying again with the same operation ID is safe."""


class AzureEmail:
    def __init__(self):
        from azure.communication.email import EmailClient

        # DRP schedules its own retries
        self.client = EmailClient.from_connection_string(
            settings.ACS_CONNECTION_STRING, retry_total=0, connection_timeout=10, read_timeout=30
        )

    def send(self, *, operation_id, to, name, subject, text, html):
        from azure.core.exceptions import AzureError, HttpResponseError

        try:
            poller = self.client.begin_send({
                "senderAddress": settings.ACS_SENDER_ADDRESS,
                "recipients": {"to": [{"address": to, "displayName": name or to}]},
                "content": {"subject": subject, "plainText": text, "html": html},
            }, operation_id=str(operation_id))
            result = poller.result(SEND_WAIT_SECONDS) or {}
        except HttpResponseError as exc:
            if exc.status_code == 429:
                wait = (exc.response.headers.get("Retry-After") if exc.response else None) or "60"
                raise SendThrottled(int(wait) if wait.isdigit() else 60) from exc
            # 401 and 403 mean the connection is set up wrongly, not that this email is bad
            if exc.status_code and 400 <= exc.status_code < 500 and exc.status_code not in (401, 403, 408, 409):
                raise SendRefused(exc.message) from exc
            raise SendUncertain(exc.message) from exc
        except AzureError as exc:
            raise SendUncertain(str(exc)) from exc
        status = result.get("status")
        if status in ("Failed", "Canceled"):
            raise SendRefused((result.get("error") or {}).get("message") or "Azure could not send this email.")
        if status != "Succeeded":
            raise SendUncertain(f"Azure is still working on it ({status}).")


def is_connected():
    return bool(settings.ACS_CONNECTION_STRING and settings.ACS_SENDER_ADDRESS)


def get_provider():
    """The way to send emails, or None while no email service is connected."""
    return AzureEmail() if is_connected() else None
