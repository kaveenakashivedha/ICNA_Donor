from datetime import date, datetime, time, timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import ProtectedError, Sum
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from core import volunteering
from core.audit import record_audit
from core.exceptions import Conflict
from core.models import EventCampaign, ShiftSignup, VolunteerJob, VolunteerShift
from core.permissions import IsDonor, IsVolunteerCoordinator
from core.views.donor import find_donor
from core.volunteering import serialize_event, serialize_shift

Status = ShiftSignup.Status


class VolunteerView(APIView):
    def handle_exception(self, exc):
        if isinstance(exc, volunteering.NotPossible):
            exc = Conflict(str(exc))
        return super().handle_exception(exc)


def checked(serializer_class, data, instance=None):
    serializer = serializer_class(instance, data=data)
    serializer.is_valid(raise_exception=True)
    return serializer


def midnight(day):
    return timezone.make_aware(datetime.combine(day, time()))


class MonthSerializer(serializers.Serializer):
    month = serializers.RegexField(r"^20\d\d-(0[1-9]|1[0-2])$", required=False)


def requested_month(request):
    """The first moment of ?month=2026-10, and of the month after it."""
    month = checked(MonthSerializer, request.query_params).validated_data.get("month")
    first = date.fromisoformat(f"{month}-01") if month else timezone.localdate().replace(day=1)
    return midnight(first), midnight((first + timedelta(days=32)).replace(day=1))


# --- Donors ---


class EventCalendarView(APIView):
    """GET /api/v1/events/?month=2026-10 — published events on any day of that month."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        start, end = requested_month(request)
        events = EventCampaign.objects.filter(is_published=True, starts_at__lt=end, ends_at__gte=start)
        recruiting = set(volunteering.open_to_donors().values_list("job__campaign_id", flat=True))
        return Response({"results": [{**serialize_event(e), "needs_volunteers": e.id in recruiting} for e in events]})


class MyVolunteeringView(VolunteerView):
    """GET /api/v1/volunteer/ — open shifts, and the signed-in donor's own."""

    permission_classes = [IsDonor]

    def get(self, request):
        now = timezone.now()
        mine = volunteering.my_signups(request.user)
        coming = mine.filter(status=Status.CONFIRMED, shift__ends_at__gte=now).order_by("shift__starts_at")
        history = mine.filter(volunteering.TAKES_A_PLACE, shift__ends_at__lt=now).order_by("-shift__starts_at")
        completed = mine.filter(status=Status.COMPLETED)

        def rows(signups):
            return [{
                **serialize_shift(s.shift), "status": s.status, "logged_hours": s.hours,
                "can_leave": s.status == Status.CONFIRMED and s.shift.starts_at > now,
            } for s in signups]

        return Response({
            "open": [serialize_shift(s) for s in volunteering.open_to_donors()[:200]],
            "coming": rows(coming),
            "history": rows(history[:50]),
            "completed": completed.count(),
            "hours": float(completed.aggregate(t=Sum("hours"))["t"] or 0),
        })


class SignupView(VolunteerView):
    """POST, DELETE /api/v1/volunteer/shifts/{id}/signup/ — join or leave."""

    permission_classes = [IsDonor]

    def post(self, request, shift_id):
        get_object_or_404(VolunteerShift, id=shift_id)
        volunteering.join(shift_id, request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)

    def delete(self, request, shift_id):
        get_object_or_404(VolunteerShift, id=shift_id)
        volunteering.leave(shift_id, request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)


# --- Coordinators ---


class CoordinatorView(VolunteerView):
    permission_classes = [IsVolunteerCoordinator]

    def audit(self, action, record, metadata=None):
        record_audit(self.request, action, record._meta.model_name, record.pk, metadata or {})


class EventSerializer(serializers.ModelSerializer):
    class Meta:
        model = EventCampaign
        fields = ("id", "name", "description", "location", "starts_at", "ends_at", "is_published")

    def validate(self, data):
        if data["ends_at"] <= data["starts_at"]:
            raise ValidationError({"detail": "The event must end after it starts."})
        return data


class JobSerializer(serializers.ModelSerializer):
    campaign = serializers.PrimaryKeyRelatedField(
        queryset=EventCampaign.objects.all(), error_messages={"does_not_exist": "Choose an event.", "invalid": "Choose an event."}
    )

    class Meta:
        model = VolunteerJob
        fields = ("id", "campaign", "name", "description", "location", "is_published")


class ShiftSerializer(serializers.Serializer):
    starts_at = serializers.DateTimeField()
    hours = serializers.DecimalField(max_digits=4, decimal_places=2, min_value=Decimal("0.25"), max_value=Decimal(24))
    places = serializers.IntegerField(min_value=1, max_value=10_000)

    def validate(self, data):
        data["ends_at"] = data["starts_at"] + timedelta(minutes=int(data.pop("hours") * 60))
        return data


class SavedRecordView(CoordinatorView):
    """Shared by events and jobs, which are saved the same way."""

    def save(self, serializer_class, instance=None):
        serializer = checked(serializer_class, self.request.data, instance)
        with transaction.atomic():
            record = serializer.save()
            self.audit(f"{record._meta.model_name}.{'changed' if instance else 'added'}", record, {"name": record.name})
        return Response(serializer.data, status=status.HTTP_200_OK if instance else status.HTTP_201_CREATED)

    def remove(self, record, refusal):
        try:
            with transaction.atomic():
                self.audit(f"{record._meta.model_name}.deleted", record, {"name": record.name})
                record.delete()
        except ProtectedError:
            raise Conflict(refusal)
        return Response(status=status.HTTP_204_NO_CONTENT)


class EventListView(SavedRecordView):
    """GET, POST /api/v1/events/manage/ — ?view=past for those that ended."""

    def get(self, request):
        now, events = timezone.now(), EventCampaign.objects.prefetch_related("jobs")
        if request.query_params.get("view") == "past":
            events = events.filter(ends_at__lt=now).order_by("-starts_at")
        else:
            events = events.filter(ends_at__gte=now)
        return Response({"results": [{**serialize_event(e), "jobs": len(e.jobs.all())} for e in events[:200]]})

    def post(self, request):
        return self.save(EventSerializer)


class EventDetailView(SavedRecordView):
    """GET, PUT, DELETE /api/v1/events/manage/{id}/"""

    def get(self, request, event_id):
        event = get_object_or_404(EventCampaign, id=event_id)
        return Response({**serialize_event(event), "jobs": event.jobs.count()})

    def put(self, request, event_id):
        return self.save(EventSerializer, get_object_or_404(EventCampaign, id=event_id))

    def delete(self, request, event_id):
        event = get_object_or_404(EventCampaign, id=event_id)
        return self.remove(event, "This event has volunteer jobs, so it cannot be deleted. Unpublish it to hide it.")


class JobListView(SavedRecordView):
    """GET /api/v1/volunteer/manage/ — every job, with the totals of its coming shifts. POST adds a job."""

    def get(self, request):
        totals = {}
        for shift in volunteering.shifts().filter(starts_at__gt=timezone.now()):
            row = totals.setdefault(shift.job_id, {"shifts": 0, "open": 0, "filled": 0})
            row["shifts"] += 1
            row["open"] += max(shift.places - shift.filled, 0)
            row["filled"] += shift.filled
        none = {"shifts": 0, "open": 0, "filled": 0}
        return Response({"results": [{
            "id": str(job.id), "name": job.name, "description": job.description, "location": job.location,
            "is_published": job.is_published, "event_id": str(job.campaign_id), "event": job.campaign.name,
            "event_published": job.campaign.is_published, **totals.get(job.id, none),
        } for job in VolunteerJob.objects.select_related("campaign")]})

    def post(self, request):
        return self.save(JobSerializer)


class JobDetailView(SavedRecordView):
    """GET (its shifts), PUT, DELETE /api/v1/volunteer/manage/jobs/{id}/ — POST adds a shift."""

    def get(self, request, job_id):
        job = get_object_or_404(VolunteerJob, id=job_id)
        found = volunteering.shifts().filter(job=job).order_by("-starts_at")[:200]
        return Response({"results": [serialize_shift(s) for s in found]})

    def put(self, request, job_id):
        return self.save(JobSerializer, get_object_or_404(VolunteerJob, id=job_id))

    def delete(self, request, job_id):
        job = get_object_or_404(VolunteerJob, id=job_id)
        return self.remove(job, "This job has shifts on record, so it cannot be deleted. Unpublish it to hide it.")

    @transaction.atomic
    def post(self, request, job_id):
        job = get_object_or_404(VolunteerJob, id=job_id)
        shift = volunteering.add_shift(job, checked(ShiftSerializer, request.data).validated_data)
        self.audit("volunteershift.added", shift, {"job": job.name, "starts_at": shift.starts_at.isoformat()})
        return Response(serialize_shift(shift), status=status.HTTP_201_CREATED)


class ShiftCalendarView(CoordinatorView):
    """GET /api/v1/volunteer/manage/calendar/?month=2026-10"""

    def get(self, request):
        start, end = requested_month(request)
        return Response({
            "results": [serialize_shift(s) for s in volunteering.shifts().filter(starts_at__gte=start, starts_at__lt=end)]
        })


class ReasonSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")


class ShiftDetailView(CoordinatorView):
    """GET (with its roster), PUT, DELETE /api/v1/volunteer/manage/shifts/{id}/"""

    def get(self, request, shift_id):
        shift = get_object_or_404(VolunteerShift.objects.select_related("job__campaign"), id=shift_id)
        signups = shift.signups.select_related("volunteer").order_by("volunteer__first_name", "joined_at")
        roster = [s for s in signups if s.status != Status.CANCELLED]
        return Response({
            **serialize_shift(shift),
            "filled": len(roster),
            "open": max(shift.places - len(roster), 0),
            "cancel_reason": shift.cancel_reason,
            "started": shift.starts_at <= timezone.now(),
            "ever_joined": bool(signups),
            "roster": [{
                "id": str(s.id), "volunteer_id": str(s.volunteer_id), "name": s.volunteer.full_name,
                "email": s.volunteer.email, "status": s.status, "hours": s.hours, "joined_at": s.joined_at,
            } for s in roster],
        })

    @transaction.atomic
    def put(self, request, shift_id):
        get_object_or_404(VolunteerShift, id=shift_id)
        shift = volunteering.change_shift(shift_id, checked(ShiftSerializer, request.data).validated_data)
        self.audit("volunteershift.changed", shift, {"starts_at": shift.starts_at.isoformat(), "places": shift.places})
        return Response(serialize_shift(shift))

    @transaction.atomic
    def delete(self, request, shift_id):
        shift = get_object_or_404(VolunteerShift, id=shift_id)
        reason = checked(ReasonSerializer, request.data).validated_data["reason"]
        kept = volunteering.remove_shift(shift_id, reason)
        self.audit(f"volunteershift.{'cancelled' if kept else 'deleted'}", shift, {"reason": reason})
        return Response(status=status.HTTP_204_NO_CONTENT)


class AddVolunteerSerializer(serializers.Serializer):
    volunteer_id = serializers.UUIDField()


class AttendanceRowSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    status = serializers.ChoiceField(choices=[Status.CONFIRMED, Status.COMPLETED, Status.NO_SHOW])
    hours = serializers.DecimalField(
        max_digits=4, decimal_places=2, min_value=Decimal(0), max_value=Decimal(24), required=False, allow_null=True
    )


class AttendanceSerializer(serializers.Serializer):
    rows = AttendanceRowSerializer(many=True, allow_empty=False)


class RosterView(CoordinatorView):
    """POST { "volunteer_id" } adds someone. PATCH { "rows": [...] } records attendance."""

    @transaction.atomic
    def post(self, request, shift_id):
        shift = get_object_or_404(VolunteerShift, id=shift_id)
        volunteer = find_donor(checked(AddVolunteerSerializer, request.data).validated_data["volunteer_id"])
        if not volunteer:
            raise ValidationError({"detail": "Choose someone from the search results."})
        volunteering.join(shift_id, volunteer, by_coordinator=True)
        self.audit("roster.added", shift, {"volunteer_id": str(volunteer.id)})
        return Response(status=status.HTTP_204_NO_CONTENT)

    @transaction.atomic
    def patch(self, request, shift_id):
        shift = get_object_or_404(VolunteerShift, id=shift_id)
        rows = checked(AttendanceSerializer, request.data).validated_data["rows"]
        volunteering.record_attendance(shift_id, rows)
        self.audit("roster.attendance", shift, {"rows": [
            {"id": str(r["id"]), "status": r["status"], "hours": str(r["hours"]) if r.get("hours") is not None else None}
            for r in rows
        ]})
        return Response(status=status.HTTP_204_NO_CONTENT)


class RosterMemberView(CoordinatorView):
    """DELETE /api/v1/volunteer/manage/shifts/{id}/roster/{signup id}/"""

    @transaction.atomic
    def delete(self, request, shift_id, signup_id):
        signup = get_object_or_404(ShiftSignup.objects.select_related("shift", "volunteer"), id=signup_id, shift_id=shift_id)
        volunteering.leave(shift_id, signup.volunteer)
        self.audit("roster.removed", signup.shift, {"volunteer_id": str(signup.volunteer_id)})
        return Response(status=status.HTTP_204_NO_CONTENT)


class RangeSerializer(serializers.Serializer):
    start = serializers.DateField()
    end = serializers.DateField()

    def validate(self, data):
        if data["end"] < data["start"]:
            raise ValidationError({"detail": "The last day must be after the first."})
        return data


class ReportView(CoordinatorView):
    """GET /api/v1/volunteer/manage/report/?start=2026-10-01&end=2026-12-31 — both days included."""

    def get(self, request):
        days = checked(RangeSerializer, request.query_params).validated_data
        return Response(volunteering.report(midnight(days["start"]), midnight(days["end"] + timedelta(days=1))))
