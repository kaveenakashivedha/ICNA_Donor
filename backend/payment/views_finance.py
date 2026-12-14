"""Finance pages: payments and refunds, disputes, recurring gifts and reconciliation."""
from django.db import transaction
from django.db.models import Q
from django.http import Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.exceptions import ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from core.audit import record_audit
from core.permissions import IsFinanceAdmin
from payment import recurring
from payment.gateways import get_gateway
from payment.models import (
    PaymentDispute, PaymentIntent, PaymentRefund, Payout, ReconciliationEntry, ReconciliationRun, RecurringSchedule,
)
from payment.reconciliation import missing_at_gateway, open_run, resolve, serialize_entry, serialize_payout
from payment.refunds import RefundNotAllowed, money_held, open_refund, refundable, send_refund
from payment.views import Conflict, change_schedule


def serialize_refund(refund):
    return {
        "id": str(refund.id),
        "payment_id": str(refund.payment_intent_id),
        "donor_name": refund.payment_intent.donor_name,
        "donor_email": refund.payment_intent.donor_email,
        "amount_cents": refund.amount,
        "status": refund.status,
        "reason": refund.get_reason_display(),
        "note": refund.note,
        "error": refund.last_error,
        "created_at": refund.created_at,
    }


def serialize_payment(payment):
    return {
        "id": str(payment.id),
        "donor_name": payment.donor_name,
        "donor_email": payment.donor_email,
        "amount_cents": payment.amount,
        "refundable_cents": refundable(payment),
        "status": payment.status,
        "paid_at": payment.confirmed_at,
        "gateway": payment.get_gateway_display(),
        "reference": payment.provider_payment_id,
        "recurring": payment.schedule_id is not None,
        "donate_to": payment.metadata.get("donate_to", ""),
        "donation_type": payment.metadata.get("donation_type", ""),
        "project": payment.metadata.get("project", ""),
    }


class FinanceView(APIView):
    permission_classes = [IsFinanceAdmin]

    def paginated(self, records, serialize, **extra):
        paginator = PageNumberPagination()
        page = paginator.paginate_queryset(records, self.request, view=self)
        response = paginator.get_paginated_response([serialize(r) for r in page])
        response.data.update(extra)
        return response


class PaymentListView(FinanceView):
    """GET /api/v1/payments/received/?q=&page= — completed payments, to find the one to refund."""

    def get(self, request):
        payments = PaymentIntent.objects.exclude(confirmed_at=None).order_by("-confirmed_at")
        for word in request.query_params.get("q", "").split():
            payments = payments.filter(
                Q(donor_name__icontains=word) | Q(donor_email__icontains=word) | Q(provider_payment_id=word)
            )
        return self.paginated(payments, serialize_payment)


class PaymentDetailView(FinanceView):
    """GET /api/v1/payments/received/{id}/ — one payment with its refunds."""

    def get(self, request, payment_id):
        payment = get_object_or_404(PaymentIntent.objects.exclude(confirmed_at=None), id=payment_id)
        refunds = payment.refunds.select_related("payment_intent")
        return Response({
            **serialize_payment(payment),
            "disputed": money_held(payment),
            "own": payment.donor_id == request.user.id,
            "refunds": [serialize_refund(r) for r in refunds],
        })


class RefundSerializer(serializers.Serializer):
    payment_id = serializers.UUIDField()
    amount = serializers.IntegerField(min_value=1)  # cents
    reason = serializers.ChoiceField(choices=PaymentRefund.Reason.choices)
    note = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")
    idempotency_key = serializers.UUIDField()

    def validate(self, data):
        if data["reason"] == PaymentRefund.Reason.OTHER and not data["note"]:
            raise ValidationError({"detail": "Add a note that explains the reason."})
        return data


class RefundView(FinanceView):
    """
    GET /api/v1/payments/refunds/ — all refunds, newest first.
    POST — refund a payment. Sending the same idempotency_key again never refunds twice.
    """

    def get(self, request):
        return self.paginated(PaymentRefund.objects.select_related("payment_intent"), serialize_refund)

    def post(self, request):
        serializer = RefundSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            with transaction.atomic(using="payment"):
                refund, created = open_refund(
                    payment_id=data["payment_id"], amount=data["amount"], reason=data["reason"], note=data["note"],
                    idempotency_key=str(data["idempotency_key"]), authorized_by=request.user,
                )
                if created:
                    record_audit(request, "refund.requested", "payment", refund.payment_intent_id, {
                        "refund_id": str(refund.id), "amount_cents": refund.amount,
                        "reason": refund.reason, "note": refund.note,
                    })
        except PaymentIntent.DoesNotExist as exc:
            raise Http404 from exc
        except RefundNotAllowed as exc:
            raise Conflict(str(exc)) from exc
        if refund.status == PaymentRefund.Status.PENDING:
            refund = send_refund(refund)
        return Response(serialize_refund(refund), status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


class DisputeListView(FinanceView):
    """GET /api/v1/payments/disputes/ — the ones needing an answer first, by deadline."""

    def get(self, request):
        disputes = PaymentDispute.objects.select_related("payment_intent")
        urgent = disputes.filter(status__in=PaymentDispute.NEEDS_ACTION).order_by("evidence_due_by")
        rest = disputes.exclude(status__in=PaymentDispute.NEEDS_ACTION).order_by("-created_at")
        return Response({
            "last_checked": last_checked(),
            "needs_action": [self.serialize(d) for d in urgent],
            "others": [self.serialize(d) for d in rest[:200]],
        })

    @staticmethod
    def serialize(dispute):
        payment = dispute.payment_intent
        return {
            "id": str(dispute.id),
            "payment_id": str(payment.id),
            "donor_name": payment.donor_name,
            "donor_email": payment.donor_email,
            "amount_cents": dispute.amount,
            "reason": dispute.reason,
            "status": dispute.status,
            "evidence_due_by": dispute.evidence_due_by,
            "overdue": bool(dispute.evidence_due_by and dispute.evidence_due_by < timezone.now()),
            "gateway": payment.get_gateway_display(),
            "gateway_url": get_gateway(payment.gateway).dashboard_url(payment),
        }


class ScheduleListView(FinanceView):
    """GET /api/v1/payments/recurring/?status=&page="""

    def get(self, request):
        schedules = recurring.started(RecurringSchedule.objects.all())
        counts = {s: schedules.filter(status=s).count() for s in ("active", "past_due", "paused", "cancelled")}
        wanted = request.query_params.get("status")
        if wanted in counts:
            schedules = schedules.filter(status=wanted)
        return self.paginated(
            schedules,
            lambda s: {**recurring.serialize_schedule(s), "donor_name": s.donor_name, "donor_email": s.donor_email},
            counts=counts,
        )


class ScheduleCancelView(FinanceView):
    """POST /api/v1/payments/recurring/{id}/cancel/ — for donors who ask ICNA to stop their gift."""

    def post(self, request, schedule_id):
        schedule = get_object_or_404(recurring.started(RecurringSchedule.objects.all()), id=schedule_id)
        schedule = change_schedule(lambda: recurring.cancel(schedule))
        record_audit(request, "recurring.cancelled", "recurring_schedule", schedule.id, {
            "amount_cents": schedule.amount, "frequency": schedule.frequency,
        })
        return Response(recurring.serialize_schedule(schedule))


def last_checked():
    run = ReconciliationRun.objects.filter(status=ReconciliationRun.Status.COMPLETED).first()
    return run.finished_at if run else None


class ReconciliationView(FinanceView):
    """
    GET /api/v1/payments/reconciliation/ — payouts, with anything that does not match.
    POST — compare with the gateway now. It runs in the background.
    """

    def get(self, request):
        latest = ReconciliationRun.objects.first()
        exceptions = ReconciliationEntry.objects.filter(match__in=ReconciliationEntry.EXCEPTIONS)
        missing = missing_at_gateway()
        return self.paginated(
            Payout.objects.all(), serialize_payout,
            last_checked=last_checked(),
            latest_run={"status": latest.status} if latest else None,
            exception_count=exceptions.count(),
            exceptions=[serialize_entry(e) for e in exceptions.select_related("payment_intent")[:100]],
            missing_count=missing.count(),
            missing=[serialize_payment(p) for p in missing[:100]],
            waiting_count=ReconciliationEntry.objects.filter(payout=None, transaction_type="charge").count(),
        )

    def post(self, request):
        from tasks.payment_tasks import compare_with_gateway

        run = open_run()
        if run:
            try:
                compare_with_gateway.delay(str(run.id))
            except Exception:
                ReconciliationRun.objects.filter(id=run.id).update(
                    status=ReconciliationRun.Status.FAILED, finished_at=timezone.now(), last_error="Could not be queued."
                )
                raise
        return Response({"started": bool(run)}, status=status.HTTP_202_ACCEPTED)


class ResolveSerializer(serializers.Serializer):
    note = serializers.CharField(max_length=500)


class ReconciliationResolveView(FinanceView):
    """POST /api/v1/payments/reconciliation/{entry id}/resolve/ { "note": "..." }"""

    def post(self, request, entry_id):
        get_object_or_404(ReconciliationEntry, id=entry_id)
        serializer = ResolveSerializer(data=request.data)
        if not serializer.is_valid():
            raise ValidationError({"detail": "Explain the difference in a note, up to 500 characters."})
        note = serializer.validated_data["note"]
        with transaction.atomic(using="payment"):
            entry = resolve(entry_id, note, request.user)
            record_audit(request, "reconciliation.resolved", "reconciliation_entry", entry.id, {
                "reference": entry.provider_transaction_id, "note": note,
            })
        return Response(serialize_entry(entry))
