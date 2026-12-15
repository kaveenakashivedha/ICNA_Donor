from django.conf import settings
from django.db import transaction
from django.db.models import Count, Q
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.exceptions import ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from core.audit import record_audit
from core.exceptions import Conflict
from core.models import DRPRole
from core.permissions import IsDonor, IsFinanceAdmin
from core.services import contacts
from donation import receipts
from donation.models import Donation, ReceiptBatch, ReceiptIssuer, TaxReceipt
from donation.options import Field, every_name
from donation.services import cents, serialize_donation

Status = TaxReceipt.ReceiptStatus


def checked(serializer_class, data, **kwargs):
    serializer = serializer_class(data=data, **kwargs)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


def paginated(view, records, serialize):
    paginator = PageNumberPagination()
    page = paginator.paginate_queryset(records, view.request, view=view)
    return paginator.get_paginated_response(serialize(page))


# --- Donor ---


class MyReceiptsView(APIView):
    """GET /api/v1/receipts/?page= — the signed-in donor's receipts, newest first."""

    permission_classes = [IsDonor]

    def get(self, request):
        mine = TaxReceipt.objects.filter(donor_id=request.user.id).exclude(status=Status.PENDING).exclude(
            status=Status.VOID, pdf_file=""  # Cancelled before the donor ever had it
        ).select_related("donation", "issuer").order_by("-tax_year", "-donation__donated_at")
        return paginated(self, mine, lambda page: [receipts.serialize_receipt(r) for r in page])


class ReceiptFileView(APIView):
    """GET /api/v1/receipts/{id}/file/ — for the donor while it is valid, and for Finance always."""

    permission_classes = [IsAuthenticated]

    def get(self, request, receipt_id):
        found = TaxReceipt.objects.exclude(pdf_file="")
        if not request.user.has_role(DRPRole.FINANCE):
            found = found.filter(donor_id=request.user.id, status=Status.ISSUED)
        receipt = get_object_or_404(found, id=receipt_id)
        response = FileResponse(
            receipt.pdf_file.open("rb"), as_attachment=True, filename=f"{receipt.receipt_number}.pdf",
            content_type="application/pdf",
        )
        response["X-Content-Type-Options"] = "nosniff"
        return response


# --- Finance ---


class FinanceReceiptView(APIView):
    permission_classes = [IsFinanceAdmin]

    def handle_exception(self, exc):
        if isinstance(exc, receipts.ReceiptNotAllowed):
            exc = Conflict(str(exc))
        return super().handle_exception(exc)

    def audited(self, action, change, **metadata):
        """Make the change and its audit record together: if one fails, neither is kept."""
        with transaction.atomic(using="donation"):
            receipt = change()
            record_audit(self.request, f"receipt.{action}", "tax_receipt", receipt.id, {
                "number": receipt.receipt_number, "amount_cents": cents(receipt.amount), **metadata,
            })
        return receipt


class YearSerializer(serializers.Serializer):
    year = serializers.IntegerField(min_value=2000, max_value=2200)

    def validate_year(self, value):
        if value > timezone.localdate().year:
            raise ValidationError("Choose this year or an earlier one.")
        return value


class WaitingView(FinanceReceiptView):
    """GET /api/v1/receipts/waiting/?year=&page= — eligible gifts without a receipt, and what each still needs."""

    def get(self, request):
        year = checked(YearSerializer, {"year": request.query_params.get("year", timezone.localdate().year)})["year"]
        issuers = receipts.active_issuers()

        def rows(page):
            people = contacts(d.donor_id for d in page)
            return [{
                **serialize_donation(d),
                "donor_name": d.donor_name,
                "donor_email": d.donor_email,
                "eligible_cents": cents(receipts.eligible_amount(d)),
                "problem": receipts.problem(d, people.get(str(d.donor_id)), issuers, request.user.id),
            } for d in page]

        return paginated(self, receipts.without_receipt(year), rows)


class LedgerFilter(serializers.Serializer):
    q = serializers.CharField(required=False, allow_blank=True, default="")
    status = serializers.ChoiceField(
        choices=["pending", "issued", "void", "correct"], required=False, allow_blank=True, default=""
    )


class ReceiptLedgerView(FinanceReceiptView):
    """GET /api/v1/receipts/ledger/?q=&status=&page= — every receipt. status=correct lists those that no longer match."""

    def get(self, request):
        filters = checked(LedgerFilter, request.query_params)
        wanted = filters["status"]
        found = receipts.to_correct() if wanted == "correct" else TaxReceipt.objects.all()
        if wanted and wanted != "correct":
            found = found.filter(status=wanted)
        for word in filters["q"].split():
            found = found.filter(
                Q(receipt_number__icontains=word) | Q(donor_name__icontains=word) | Q(donor_email__icontains=word)
            )
        response = paginated(
            self, found.select_related("donation", "issuer").order_by("-created_at"),
            lambda page: [receipts.serialize_for_finance(r) for r in page],
        )
        response.data.update(
            correct_count=receipts.to_correct().count(),
            live=settings.RECEIPTS_LIVE,
            issuers=ReceiptIssuer.objects.filter(is_active=True).count(),
        )
        return response


class ReceiptDetailView(FinanceReceiptView):
    """GET /api/v1/receipts/ledger/{id}/"""

    def get(self, request, receipt_id):
        receipt = get_object_or_404(
            TaxReceipt.objects.select_related("donation", "issuer", "replaces", "replaced_by"), id=receipt_id
        )

        def other(r):
            return {"id": str(r.id), "number": r.receipt_number} if r else None

        return Response({
            **receipts.serialize_for_finance(receipt),
            "replaces": other(receipt.replaces),
            "replaced_by": other(getattr(receipt, "replaced_by", None)),
            "in_kind": receipts.is_in_kind(receipt.donation),
            "own": receipt.donor_id == request.user.id,
            "sharepoint_url": receipt.sharepoint_url,
        })


class DetailsSerializer(serializers.Serializer):
    """What Finance may fill in or correct. Empty values come from the donor's profile."""

    amount_cents = serializers.IntegerField()
    name = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    address = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")
    description = serializers.CharField(max_length=1000, required=False, allow_blank=True, default="")

    def validate(self, data):
        data["expected_cents"] = data.pop("amount_cents")
        return data


class GiftView(FinanceReceiptView):
    """
    GET /api/v1/receipts/gifts/{donation id}/ — what the receipt would say.
    POST — issue it.
    """

    def get(self, request, donation_id):
        donation = get_object_or_404(Donation.objects.select_related("offline_detail"), id=donation_id)
        contact = contacts([donation.donor_id]).get(str(donation.donor_id))
        issuers = receipts.active_issuers()
        issuer = receipts.find_issuer(donation.donate_to, issuers)
        current = donation.tax_receipts.exclude(status=Status.VOID).first()
        # Finance can fill in whatever is missing here, so only lasting problems count
        blocked = receipts.problem(donation, contact, issuers, request.user.id, name="-", address="-", description="-")
        return Response({
            **serialize_donation(donation),
            "donor_name": (contact and contact.name) or donation.donor_name,
            "donor_email": donation.donor_email,
            "donor_address": contact.address if contact else "",
            "eligible_cents": cents(receipts.eligible_amount(donation)),
            "issuer": issuer.legal_name if issuer else "",
            "in_kind": receipts.is_in_kind(donation),
            "problem": blocked,
            "receipt_id": str(current.id) if current else None,
            "live": settings.RECEIPTS_LIVE,
        })

    def post(self, request, donation_id):
        get_object_or_404(Donation, id=donation_id)
        details = checked(DetailsSerializer, request.data)
        receipt = self.audited("issued", lambda: receipts.prepare(donation_id, request.user.id, **details))
        return Response(receipts.serialize_for_finance(receipts.try_finish(receipt)), status=status.HTTP_201_CREATED)


class ReasonSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=500, error_messages={
        "blank": "Give a reason.", "required": "Give a reason.", "max_length": "Give a reason, up to 500 characters.",
    })


class VoidView(FinanceReceiptView):
    """POST /api/v1/receipts/ledger/{id}/void/ { "reason": "..." } — the donor sees the reason."""

    def post(self, request, receipt_id):
        get_object_or_404(TaxReceipt, id=receipt_id)
        reason = checked(ReasonSerializer, request.data)["reason"]
        receipt = self.audited("cancelled", lambda: receipts.void(receipt_id, request.user.id, reason), reason=reason)
        return Response(receipts.serialize_for_finance(receipt))


class ReplaceView(FinanceReceiptView):
    """POST /api/v1/receipts/ledger/{id}/replace/ — a reason, and the corrected details."""

    def post(self, request, receipt_id):
        old = get_object_or_404(TaxReceipt, id=receipt_id)
        reason = checked(ReasonSerializer, request.data)["reason"]
        details = checked(DetailsSerializer, request.data)
        receipt = self.audited(
            "replaced", lambda: receipts.replace(receipt_id, request.user.id, reason, **details),
            reason=reason, replaces=old.receipt_number,
        )
        return Response(receipts.serialize_for_finance(receipts.try_finish(receipt)), status=status.HTTP_201_CREATED)


def serialize_batch(batch):
    return {
        "id": str(batch.id), "tax_year": batch.tax_year, "status": batch.status, "total": batch.total_receipts,
        "issued": batch.generated_count, "skipped": batch.failed_count, "started_at": batch.started_at,
        "completed_at": batch.completed_at,
    }


class BatchListView(FinanceReceiptView):
    """GET /api/v1/receipts/batches/ — the latest yearly runs. POST { "year": 2026 } starts one."""

    def get(self, request):
        return Response({"results": [serialize_batch(b) for b in ReceiptBatch.objects.all()[:10]]})

    def post(self, request):
        from tasks.donation_tasks import run_receipt_batch

        year = checked(YearSerializer, request.data)["year"]
        if not receipts.active_issuers():
            raise Conflict("Add a receipt issuer first.")
        with transaction.atomic(using="donation"):
            batch = receipts.open_batch(year, request.user.id)
            if not batch:
                raise Conflict("Receipts are already being created. Please wait until that finishes.")
            record_audit(request, "receipt.batch_started", "receipt_batch", batch.id, {"year": year})
            transaction.on_commit(lambda: run_receipt_batch.delay(str(batch.id)), using="donation", robust=True)
        return Response(serialize_batch(batch), status=status.HTTP_202_ACCEPTED)


class IssuerSerializer(serializers.ModelSerializer):
    covers = serializers.ListField(child=serializers.CharField(), required=False, default=list)

    class Meta:
        model = ReceiptIssuer
        fields = (
            "id", "legal_name", "registration_number", "address", "place_of_issue", "signatory_name", "signatory_title",
            "receipt_prefix", "covers", "is_active",
        )
        extra_kwargs = {
            name: {"required": True, "allow_blank": False}
            for name in ("place_of_issue", "signatory_name", "receipt_prefix")
        }

    def validate_covers(self, value):
        # Hidden choices and earlier names stay valid: gifts already made still need receipts
        allowed = {*every_name(Field.DONATE_TO), *getattr(self.instance, "covers", [])}
        if not set(value) <= allowed:
            raise ValidationError("Choose from the listed options.")
        return value

    def validate(self, data):
        if data.get("is_active", True):
            for other in ReceiptIssuer.objects.filter(is_active=True).exclude(id=getattr(self.instance, "id", None)):
                if not data["covers"] and not other.covers:
                    raise ValidationError({"detail": f"{other.legal_name} already covers everything else. Choose what this issuer covers."})
                shared = set(data["covers"]) & set(other.covers)
                if shared:
                    raise ValidationError({"detail": f"{other.legal_name} already covers {sorted(shared)[0]}."})
        return data


class IssuerListView(FinanceReceiptView):
    """GET, POST /api/v1/receipts/issuers/"""

    def get(self, request):
        issuers = ReceiptIssuer.objects.annotate(receipt_count=Count("receipts"))
        return Response({"results": [
            {**IssuerSerializer(i).data, "receipt_count": i.receipt_count} for i in issuers
        ], "choices": every_name(Field.DONATE_TO)})

    def post(self, request):
        return self.save(request, None, "added", status.HTTP_201_CREATED)

    @staticmethod
    def save(request, issuer, action, code=status.HTTP_200_OK):
        before = dict(IssuerSerializer(issuer).data) if issuer else None
        serializer = IssuerSerializer(issuer, data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic(using="donation"):
            issuer = serializer.save()
            record_audit(request, f"receipt_issuer.{action}", "receipt_issuer", issuer.id, {
                "before": before, "after": dict(serializer.data),
            })
        return Response(serializer.data, status=code)


class IssuerDetailView(FinanceReceiptView):
    """PUT /api/v1/receipts/issuers/{id}/ — receipts already issued do not change."""

    def put(self, request, issuer_id):
        return IssuerListView.save(request, get_object_or_404(ReceiptIssuer, id=issuer_id), "changed")
