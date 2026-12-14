"""The Core service's public interface. Other services call this, never the tables."""
from dataclasses import dataclass, field

from core.models import DRPRole, NotificationPreference, PortalUser

PREFERENCES = [f.name for f in NotificationPreference._meta.fields if f.name not in ("id", "user")]


@dataclass
class Contact:
    id: str
    email: str
    name: str
    address: str = ""  # Empty unless it is complete
    turned_off: set = field(default_factory=set)  # Emails this person does not want


def preferences(user):
    saved = NotificationPreference.objects.filter(user=user).first() or NotificationPreference()
    return {name: getattr(saved, name) for name in PREFERENCES}


def _contacts(users):
    return [
        Contact(
            id=str(user.id), email=user.email, name=user.full_name, address=user.mailing_address,
            turned_off={n for n in PREFERENCES if hasattr(user, "notification_prefs") and not getattr(user.notification_prefs, n)},
        )
        for user in users.select_related("notification_prefs")
    ]


def contacts(user_ids):
    """{user ID as text: Contact} for the people who have an account."""
    ids = {i for i in user_ids if i}
    return {c.id: c for c in _contacts(PortalUser.objects.filter(id__in=ids))}


def finance_contacts():
    return _contacts(PortalUser.objects.filter(is_active=True, roles__role=DRPRole.FINANCE).distinct())
