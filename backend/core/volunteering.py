"""Events, volunteer jobs, shifts, rosters and attendance."""
from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import Count, F, Q, Sum
from django.utils import timezone

from core.models import EventCampaign, OutboxEvent, PortalUser, ShiftSignup, VolunteerShift

Status = ShiftSignup.Status
TAKES_A_PLACE = ~Q(status=Status.CANCELLED)
REMIND_BEFORE = timedelta(hours=24)


class NotPossible(Exception):
    pass


def local(moment):
    return timezone.localtime(moment)


# --- Reading ---


def shifts():
    """Shifts that are going ahead, each with how many places are `filled`."""
    return VolunteerShift.objects.filter(cancelled_at=None).select_related("job__campaign").annotate(
        filled=Count("signups", filter=~Q(signups__status=Status.CANCELLED))
    )


def open_to_donors():
    """Shifts a donor can see and join. Both the job and its event must be published."""
    return shifts().filter(
        job__is_published=True, job__campaign__is_published=True, starts_at__gt=timezone.now()
    ).order_by("starts_at")


def upcoming_events():
    return EventCampaign.objects.filter(is_published=True, ends_at__gte=timezone.now()).order_by("starts_at")


def next_shift(user):
    signup = my_signups(user).filter(status=Status.CONFIRMED, shift__ends_at__gte=timezone.now()).order_by(
        "shift__starts_at"
    ).first()
    return serialize_shift(signup.shift) if signup else None


def my_signups(user):
    return ShiftSignup.objects.filter(volunteer=user).select_related("shift__job__campaign")


def place(job):
    return job.location or job.campaign.location


def serialize_event(event):
    return {
        "id": str(event.id), "name": event.name, "description": event.description, "location": event.location,
        "starts_at": local(event.starts_at), "ends_at": local(event.ends_at), "is_published": event.is_published,
    }


def serialize_shift(shift):
    data = {
        "id": str(shift.id),
        "job_id": str(shift.job_id),
        "job": shift.job.name,
        "description": shift.job.description,
        "event": shift.job.campaign.name,
        "location": place(shift.job),
        "starts_at": local(shift.starts_at),
        "ends_at": local(shift.ends_at),
        "hours": shift.hours,
        "places": shift.places,
        "cancelled": bool(shift.cancelled_at),
    }
    if hasattr(shift, "filled"):
        data.update(filled=shift.filled, open=max(shift.places - shift.filled, 0))
    return data


# --- Joining and leaving ---


def _lock(shift_id):
    shift = VolunteerShift.objects.select_for_update(of=("self",)).select_related("job__campaign").get(id=shift_id)
    if shift.cancelled_at:
        raise NotPossible("This shift is cancelled.")
    return shift


def _announce(name, signup, **details):
    OutboxEvent.record(name, {"signup_id": signup.id, **details}, signup.id)


@transaction.atomic
def join(shift_id, volunteer, by_coordinator=False):
    """
    Give someone a place. The shift is locked, so the last place is never given twice.
    A coordinator can also add people to hidden shifts, and after the start.
    """
    shift = _lock(shift_id)
    if not by_coordinator:
        if not (shift.job.is_published and shift.job.campaign.is_published):
            raise NotPossible("This shift is not open.")
        if shift.starts_at <= timezone.now():
            raise NotPossible("This shift has already started.")
    # One join at a time per person, or two quick clicks could book overlapping shifts
    PortalUser.objects.select_for_update(no_key=True).get(id=volunteer.id)
    roster = shift.signups.filter(TAKES_A_PLACE)
    if roster.filter(volunteer=volunteer).exists():
        raise NotPossible(
            "This person is already on the roster." if by_coordinator else "You are already signed up for this shift."
        )
    if roster.count() >= shift.places:
        raise NotPossible("This shift is full.")
    clash = my_signups(volunteer).filter(
        TAKES_A_PLACE, shift__starts_at__lt=shift.ends_at, shift__ends_at__gt=shift.starts_at
    ).first()
    if clash:
        who = "This person is" if by_coordinator else "You are"
        raise NotPossible(f"{who} already signed up for {clash.shift.job.name} at that time.")
    signup, _ = ShiftSignup.objects.update_or_create(
        shift=shift, volunteer=volunteer,
        defaults={"status": Status.CONFIRMED, "hours": None, "joined_at": timezone.now(), "reminded_at": None},
    )
    if shift.starts_at > timezone.now():  # Someone added afterwards knows they were there
        _announce("VolunteerShiftJoined", signup)
    return signup


@transaction.atomic
def leave(shift_id, volunteer):
    """Free someone's place. After the start, the coordinator records a no-show instead."""
    shift = _lock(shift_id)
    if shift.starts_at <= timezone.now():
        raise NotPossible("This shift has already started.")
    signup = shift.signups.filter(volunteer=volunteer, status=Status.CONFIRMED).first()
    if not signup:
        raise NotPossible("This person is not on the roster.")
    signup.status = Status.CANCELLED
    signup.save()
    _announce("VolunteerShiftLeft", signup)
    return signup


# --- Coordinators ---


def _check_future(starts_at):
    if starts_at <= timezone.now():
        raise NotPossible("The shift must start in the future.")


def add_shift(job, data):
    _check_future(data["starts_at"])
    return VolunteerShift.objects.create(job=job, **data)


@transaction.atomic
def change_shift(shift_id, data):
    shift = _lock(shift_id)
    if shift.starts_at <= timezone.now():
        raise NotPossible("This shift has already started, so it can no longer be changed.")
    moved = (shift.starts_at, shift.ends_at) != (data["starts_at"], data["ends_at"])
    if moved:
        _check_future(data["starts_at"])
    filled = shift.signups.filter(TAKES_A_PLACE).count()
    if data["places"] < filled:
        raise NotPossible(f"{filled} people are already signed up. Remove some first, or keep at least {filled} places.")
    for name, value in data.items():
        setattr(shift, name, value)
    shift.save()
    if moved:
        confirmed = shift.signups.filter(status=Status.CONFIRMED)
        confirmed.update(reminded_at=None)
        for signup in confirmed:
            _announce("VolunteerShiftChanged", signup)
    return shift


@transaction.atomic
def remove_shift(shift_id, reason=""):
    """Delete a shift nobody ever joined. Otherwise cancel it, keep it on record and tell the volunteers."""
    shift = _lock(shift_id)
    if not shift.signups.exists():
        shift.delete()
        return None
    if shift.starts_at <= timezone.now():
        raise NotPossible("This shift has already started. Record the attendance instead.")
    confirmed = list(shift.signups.filter(status=Status.CONFIRMED))
    if confirmed and not reason:
        raise NotPossible("Give a reason. The volunteers will see it.")
    shift.cancelled_at, shift.cancel_reason = timezone.now(), reason
    shift.save()
    for signup in confirmed:
        signup.status = Status.CANCELLED
        signup.save()
        _announce("VolunteerShiftCancelled", signup, reason=reason)
    return shift


@transaction.atomic
def record_attendance(shift_id, rows):
    """Save who came and for how long. It can be corrected later."""
    shift = _lock(shift_id)
    if shift.starts_at > timezone.now():
        raise NotPossible("Attendance can be recorded once the shift starts.")
    roster = {s.id: s for s in shift.signups.filter(TAKES_A_PLACE)}
    for row in rows:
        signup = roster.get(row["id"])
        if not signup:
            raise NotPossible("The roster changed after you opened it. Please check it again.")
        signup.status = row["status"]
        signup.hours = None
        if signup.status == Status.COMPLETED:
            signup.hours = row["hours"] if row.get("hours") is not None else Decimal(str(shift.hours))
        signup.save()
    return shift


def remind():
    """Announce each shift once to its volunteers, the day before. People who joined later just got a confirmation."""
    now = timezone.now()
    due = ShiftSignup.objects.filter(
        status=Status.CONFIRMED, reminded_at=None, shift__cancelled_at=None,
        shift__starts_at__gt=now, shift__starts_at__lte=now + REMIND_BEFORE,
        joined_at__lt=F("shift__starts_at") - REMIND_BEFORE,
    )
    for signup_id in list(due.values_list("id", flat=True)):
        with transaction.atomic():
            signup = due.select_for_update(of=("self",), skip_locked=True).filter(id=signup_id).first()
            if signup:
                signup.reminded_at = now
                signup.save()
                _announce("VolunteerShiftReminderDue", signup)


def report(start, end):
    """Coverage of shifts still to come, and attendance at those that started, between two moments."""
    now = timezone.now()
    selected = list(shifts().filter(starts_at__gte=start, starts_at__lt=end))
    signups = ShiftSignup.objects.filter(shift__in=[s.id for s in selected])
    jobs = {}
    for shift in selected:
        row = jobs.setdefault(shift.job_id, {
            "id": str(shift.job_id), "job": shift.job.name, "event": shift.job.campaign.name,
            "shifts": 0, "places": 0, "filled": 0, "open": 0,
        })
        row["shifts"] += 1
        row["places"] += shift.places
        row["filled"] += shift.filled
        if shift.starts_at > now:
            row["open"] += max(shift.places - shift.filled, 0)
    counts = signups.aggregate(
        confirmed=Count("id", filter=Q(status=Status.CONFIRMED, shift__starts_at__gt=now)),
        to_record=Count("id", filter=Q(status=Status.CONFIRMED, shift__starts_at__lte=now)),
        completed=Count("id", filter=Q(status=Status.COMPLETED)),
        no_shows=Count("id", filter=Q(status=Status.NO_SHOW)),
        hours=Sum("hours"),
    )
    return {
        **counts, "hours": float(counts["hours"] or 0), "open": sum(j["open"] for j in jobs.values()),
        "jobs": sorted(jobs.values(), key=lambda j: (-j["open"], j["job"])),
    }
