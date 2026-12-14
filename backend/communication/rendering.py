"""Turns a template into an email. Administrators write plain text, so they cannot break the layout or add scripts."""
import re

from django.conf import settings
from django.template.loader import render_to_string

VARIABLE = re.compile(r"\{\{\s*(\w+)\s*\}\}")


def unknown_variables(email_type, *texts):
    used = {name for text in texts for name in VARIABLE.findall(text)}
    return sorted(used - set(email_type.variables))


def fill(text, context):
    """Insert values once, so a value that contains {{ }} is left as it is."""
    filled = VARIABLE.sub(lambda m: str(context.get(m[1], "")), text)
    return re.sub(r"\n{3,}", "\n\n", filled).strip()  # An empty value can leave a gap


def render(subject, body, context):
    return " ".join(fill(subject, context).split())[:255], fill(body, context)


def to_html(body):
    return render_to_string("communication/email.html", {"brand": settings.EMAIL_BRAND, "body": body})
