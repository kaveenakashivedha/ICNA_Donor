from datetime import date

from django.db import transaction
from django.http import FileResponse, Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from core.audit import record_audit
from core.models import DRPRole
from core.permissions import IsDonor, IsFinanceAdmin
from core.views.donor import find_donor
from donation import offline
from donation.models import OfflineGiving, OfflinePledge, ReviewStatus
from donation.options import DESIGNATION_OPTIONS

MAX_PROOF_BYTES = 10 * 1024 * 1024
# The first bytes of each allowed type. A file's name and stated type prove nothing.
PROOF_TYPES = {b"%PDF-": ".pdf", b"\xff\xd8\xff": ".jpg", b"\x89PNG\r\n\x1a\n": ".png"}


class Conflict(APIException):
    status_code = status.HTTP_409_CONFLICT


class OfflineSerializer(serializers.Serializer):
    amount_cents = serializers.IntegerField(min_value=1, max_value=999_999_999)
    donate_to = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    donation_type = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    project = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    message = serializers.CharField(max_length=1000, required=False, allow_blank=True, default="")

    def validate(self, data):
        for field, options in DESIGNATION_OPTIONS.items():
            # Keep a saved choice valid even if it later leaves the list
            if data[field] and data[field] not in options and data[field] != getattr(self.instance, field, None):
                raise ValidationError({"detail": "Choose one of the listed options."})
        return data


class GiftSerializer(OfflineSerializer):
    method = serializers.ChoiceField(choices=OfflineGiving.GivingMethod.choices)
    received_date = serializers.DateField()
    notes = serializers.CharField(max_length=1000, required=False, allow_blank=True, default="")
    proof = serializers.FileField(required=False)

    def validate_received_date(self, value):
        if not date(2000, 1, 1) <= value <= timezone.localdate():
            raise ValidationError("The payment date cannot be in the future.")
        return value

    def validate_proof(self, file):
        if file.size > MAX_PROOF_BYTES:
            raise ValidationError("The proof file must be 10 MB or smaller.")
        start = file.read(8)
        file.seek(0)
        file.safe_extension = next((ext for magic, ext in PROOF_TYPES.items() if start.startswith(magic)), None)
        if not file.safe_extension:
            raise ValidationError("The proof file must be a PDF, JPEG or PNG.")
        return file


class PledgeSerializer(OfflineSerializer):
    frequency = serializers.ChoiceField(choices=OfflinePledge.Frequency.choices)
    next_expected_date = serializers.DateField()
    end_date = serializers.DateField(required=False, allow_null=True, default=None)

    def validate(self, data):
        data = super().validate(data)
        expected = data["next_expected_date"]
        if expected < timezone.localdate() and expected != getattr(self.instance, "next_expected_date", None):
            raise ValidationError({"detail": "The next expected date cannot be in the past."})
        if data["end_date"] and data["end_date"] < expected:
            raise ValidationError({"detail": "The end date must be after the next expected date."})
        return data


SERIALIZERS = {OfflineGiving: GiftSerializer, OfflinePledge: PledgeSerializer}


def clean(model, request, instance=None):
    serializer = SERIALIZERS[model](instance, data=request.data)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


def paginated(view, request, records):
    paginator = PageNumberPagination()
    page = paginator.paginate_queryset(records, request, view=view)
    return paginator.get_paginated_response([offline.serialize_offline(r) for r in page])


class OfflineView(APIView):
    """Turns {kind} in the address into a model, and review problems into clear answers."""

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        self.model = offline.KINDS.get(kwargs["kind"])
        if not self.model:
            raise Http404

    def handle_exception(self, exc):
        if isinstance(exc, offline.ReviewConflict):
            exc = Conflict(str(exc))
        elif isinstance(exc, offline.OwnGivingReview):
            exc = PermissionDenied("Another finance administrator must approve your own giving.")
        return super().handle_exception(exc)


# --- Donor ---


class DonorOfflineView(OfflineView):
    permission_classes = [IsDonor]

    def own(self, request):
        return self.model.objects.filter(donor_id=request.user.id)


class MyOfflineListView(DonorOfflineView):
    """GET, POST /api/v1/donations/offline/{gifts|pledges}/"""

    def get(self, request, kind):
        return paginated(self, request, self.own(request))

    def post(self, request, kind):
        record = offline.submit(self.model, request.user, clean(self.model, request), entered_by=request.user)
        return Response(offline.serialize_offline(record), status=status.HTTP_201_CREATED)


class MyOfflineDetailView(DonorOfflineView):
    """GET, PUT /api/v1/donations/offline/{kind}/{id}/ — a donor can edit until Finance has reviewed it."""

    def get(self, request, kind, record_id):
        return Response(offline.serialize_offline(get_object_or_404(self.own(request), id=record_id)))

    def put(self, request, kind, record_id):
        record = get_object_or_404(self.own(request), id=record_id)
        record = offline.update(self.model, record.id, clean(self.model, request, record), by_donor=True)
        return Response(offline.serialize_offline(record))


class MyOfflineCancelView(DonorOfflineView):
    """POST /api/v1/donations/offline/{kind}/{id}/cancel/"""

    def post(self, request, kind, record_id):
        record = get_object_or_404(self.own(request), id=record_id)
        return Response(offline.serialize_offline(offline.cancel(self.model, record.id, request.user, by_donor=True)))


# --- Finance ---


class StaffEntrySerializer(serializers.Serializer):
    donor_id = serializers.UUIDField()
    approve_now = serializers.BooleanField(required=False, default=False)


class FinanceOfflineView(OfflineView):
    permission_classes = [IsFinanceAdmin]

    def audited(self, request, action, change, before=None):
        """Make the change and its audit record together: if one fails, neither is kept."""
        with transaction.atomic(using="donation"):
            record = change()
            metadata = {"after": self.snapshot(record)}
            if before:
                metadata["before"] = before
            record_audit(request, f"offline.{action}", self.model._meta.model_name, record.id, metadata)
        return offline.serialize_offline(record)

    @staticmethod
    def snapshot(record):
        data = offline.serialize_offline(record)
        keep = ("amount_cents", "donate_to", "donation_type", "project", "review_status", "review_note", "method",
                "received_date", "notes", "proof_file_name", "frequency", "next_expected_date", "end_date")
        return {k: v.isoformat() if isinstance(v, date) else v for k, v in data.items() if k in keep}


class ReviewListView(FinanceOfflineView):
    """
    GET /api/v1/donations/review/{kind}/?status=pending|reviewed — the review queue, oldest first.
    POST — record giving for a donor: the donor's fields plus donor_id and approve_now.
    """

    def get(self, request, kind):
        if request.query_params.get("status") == "reviewed":
            records = self.model.objects.exclude(review_status=ReviewStatus.PENDING).order_by("-reviewed_at")
        else:
            records = self.model.objects.filter(review_status=ReviewStatus.PENDING).order_by("created_at")
        return paginated(self, request, records)

    def post(self, request, kind):
        entry = StaffEntrySerializer(data=request.data)
        entry.is_valid(raise_exception=True)
        donor = find_donor(entry.validated_data["donor_id"])
        if not donor:
            raise ValidationError({"detail": "Choose a donor from the search results."})
        approve_now, data = entry.validated_data["approve_now"], clean(self.model, request)
        result = self.audited(
            request, "approved_on_entry" if approve_now else "entered",
            lambda: offline.submit(self.model, donor, data, entered_by=request.user, approve_now=approve_now),
        )
        return Response(result, status=status.HTTP_201_CREATED)


class ReviewDetailView(FinanceOfflineView):
    """GET, PUT /api/v1/donations/review/{kind}/{id}/"""

    def get(self, request, kind, record_id):
        return Response(offline.serialize_offline(get_object_or_404(self.model, id=record_id)))

    def put(self, request, kind, record_id):
        record = get_object_or_404(self.model, id=record_id)
        data = clean(self.model, request, record)
        return Response(self.audited(
            request, "edited", lambda: offline.update(self.model, record_id, data), before=self.snapshot(record)
        ))


class ApproveSerializer(serializers.Serializer):
    version = serializers.CharField()


class ReviewApproveView(FinanceOfflineView):
    """POST /api/v1/donations/review/{kind}/{id}/approve/ { "version": "..." }"""

    def post(self, request, kind, record_id):
        get_object_or_404(self.model, id=record_id)
        serializer = ApproveSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        version = serializer.validated_data["version"]
        return Response(self.audited(
            request, "approved", lambda: offline.approve(self.model, record_id, request.user, version)
        ))


class NoteSerializer(serializers.Serializer):
    note = serializers.CharField(max_length=500)


class ReviewNoteView(FinanceOfflineView):
    """A decision that needs an explanation: { "note": "why" }. The donor sees the note."""

    def post(self, request, kind, record_id):
        get_object_or_404(self.model, id=record_id)
        serializer = NoteSerializer(data=request.data)
        if not serializer.is_valid():
            raise ValidationError({"detail": "Give a reason, up to 500 characters."})
        note = serializer.validated_data["note"]
        return Response(self.audited(request, self.audit_name, lambda: self.decide(record_id, note)))


class ReviewCancelView(ReviewNoteView):
    """POST /api/v1/donations/review/{kind}/{id}/cancel/"""

    audit_name = "cancelled"

    def decide(self, record_id, note):
        return offline.cancel(self.model, record_id, self.request.user, note)


class ReviewReturnView(ReviewNoteView):
    """POST /api/v1/donations/review/{kind}/{id}/return/ — ask the donor to correct the record."""

    audit_name = "returned"

    def decide(self, record_id, note):
        return offline.send_back(self.model, record_id, self.request.user, note)


class ProofView(APIView):
    """GET /api/v1/donations/proof/{gift id}/ — for the donor who gave it, and Finance."""

    permission_classes = [IsAuthenticated]

    def get(self, request, record_id):
        gifts = OfflineGiving.objects.exclude(proof_file="")
        if not request.user.has_role(DRPRole.FINANCE):
            gifts = gifts.filter(donor_id=request.user.id)
        gift = get_object_or_404(gifts, id=record_id)
        response = FileResponse(gift.proof_file.open("rb"), as_attachment=True, filename=gift.proof_file_name)
        response["X-Content-Type-Options"] = "nosniff"
        return response
