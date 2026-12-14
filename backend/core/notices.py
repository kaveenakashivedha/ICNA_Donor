"""Turns volunteer events into emails. Each function only writes the email: sending happens elsewhere."""
from django.conf import settings

from communication.services import queue_email
from core.models import ShiftSignup
from core.services import contacts
from core.volunteering import local, place


def day(moment):
    moment = local(moment)
    return f"{moment:%A, %B} {moment.day}, {moment.year}"


def clock(moment):
    moment = local(moment)
    return f"{moment.hour % 12 or 12}:{moment:%M} {'a.m.' if moment.hour < 12 else 'p.m.'}"


def _about(key, still=None):
    def handle(event):
        signup = ShiftSignup.objects.select_related("shift__job__campaign").get(id=event["signup_id"])
        if still and signup.status != still:
            return  # Something newer happened, which has its own email
        shift, job = signup.shift, signup.shift.job
        contact = contacts([signup.volunteer_id])[str(signup.volunteer_id)]
        end = clock(shift.ends_at)
        if local(shift.ends_at).date() != local(shift.starts_at).date():
            end = f"{end} on {day(shift.ends_at)}"
        queue_email(key, contact, {
            "name": contact.name or "volunteer", "job": job.name, "event": job.campaign.name,
            "date": day(shift.starts_at), "time": f"{clock(shift.starts_at)} to {end}", "place": place(job),
            "reason": event.get("reason", ""), "link": f"{settings.FRONTEND_URL.rstrip('/')}/portal/volunteer",
        }, dedupe_key=event["event_id"], trigger_id=signup.id)
    return handle


Status = ShiftSignup.Status
HANDLERS = {
    "VolunteerShiftJoined": _about("volunteer_joined", Status.CONFIRMED),
    "VolunteerShiftLeft": _about("volunteer_left", Status.CANCELLED),
    "VolunteerShiftReminderDue": _about("volunteer_reminder", Status.CONFIRMED),
    "VolunteerShiftChanged": _about("volunteer_changed", Status.CONFIRMED),
    "VolunteerShiftCancelled": _about("volunteer_cancelled"),
}
