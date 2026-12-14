import logging

from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from core.permissions import IsDonor, IsFinanceAdmin
from donation.options import DESIGNATION_OPTIONS
from payment.gateways import GatewayError, GatewayNotConfigured, InvalidWebhook, get_gateway
from payment.models import Gateway, PaymentDispute, PaymentIntent, RecurringSchedule
from payment.services import process_webhook, refresh_payment, start_checkout

logger = logging.getLogger(__name__)


class PaymentUnavailable(APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE


class CheckoutSerializer(serializers.Serializer):
    amount = serializers.IntegerField(min_value=100, max_value=99_999_999)  # cents, $1 to Stripe's limit
    donate_to = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    donation_type = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    project = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    message = serializers.CharField(max_length=1000, required=False, allow_blank=True, default="")

    def validate(self, data):
        for field, options in DESIGNATION_OPTIONS.items():
            if data[field] and data[field] not in options:
                raise serializers.ValidationError({field: "Choose one of the listed options."})
        return data


class CheckoutSessionView(APIView):
    """
    POST /api/v1/payments/checkout-session/
    Start a donation. Returns the address of the gateway's payment page.
    """

    permission_classes = [IsDonor]

    def post(self, request):
        serializer = CheckoutSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        designation = dict(serializer.validated_data)
        amount = designation.pop("amount")
        try:
            payment, url = start_checkout(donor=request.user, amount=amount, designation=designation)
        except GatewayNotConfigured as exc:
            raise PaymentUnavailable("Online payments are not set up yet.") from exc
        except GatewayError as exc:
            logger.error("Checkout could not be started: %s", exc)
            raise PaymentUnavailable("The payment could not be started. Please try again.") from exc
        return Response({"payment_id": str(payment.id), "checkout_url": url}, status=status.HTTP_201_CREATED)


class PaymentStatusView(APIView):
    """
    GET /api/v1/payments/<id>/
    Used by the thank-you page. Asks the gateway directly if its webhook is late.
    """

    permission_classes = [IsDonor]

    def get(self, request, payment_id):
        payment = get_object_or_404(PaymentIntent, id=payment_id, donor_id=request.user.id)
        try:
            refresh_payment(payment)
        except Exception:
            logger.exception("Could not refresh payment %s", payment.id)
        return Response({
            "id": str(payment.id),
            "status": payment.status,
            "amount_cents": payment.amount,
            "donate_to": payment.metadata.get("donate_to", ""),
            "donation_type": payment.metadata.get("donation_type", ""),
            "project": payment.metadata.get("project", ""),
        })


class StripeWebhookView(APIView):
    """POST /api/v1/payments/webhook/ — the signature is verified before anything else."""

    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        try:
            message = get_gateway(Gateway.STRIPE).read_webhook(request.body, request.headers)
        except GatewayNotConfigured as exc:
            raise PaymentUnavailable(str(exc)) from exc
        except InvalidWebhook as exc:
            logger.warning("Stripe webhook rejected: %s", exc)
            raise ValidationError({"detail": "invalid signature"}) from exc
        try:
            process_webhook(Gateway.STRIPE, message)
        except Exception:
            logger.exception("Stripe webhook %s failed", message.event_id)
            # An error response makes Stripe send the event again later
            return Response({"received": False}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
        return Response({"received": True})


class RefundView(APIView):
    """POST /api/v1/payments/refunds/ — built in phase 5, with the donation and finance updates it needs."""

    permission_classes = [IsFinanceAdmin]

    def post(self, request):
        return Response({"detail": "Refunds are not available yet."}, status=status.HTTP_501_NOT_IMPLEMENTED)


class SubscriptionListView(APIView):
    """GET /api/v1/payments/subscriptions/"""

    permission_classes = [IsDonor]

    def get(self, request):
        schedules = RecurringSchedule.objects.filter(donor_id=request.user.id)
        data = [{
            "id": str(s.id),
            "amount": s.amount,
            "currency": s.currency,
            "frequency": s.frequency,
            "status": s.status,
            "next_payment_date": s.next_payment_date,
        } for s in schedules]
        return Response({"results": data})


class DisputeListView(APIView):
    """GET /api/v1/payments/disputes/ — Finance Admin."""

    permission_classes = [IsFinanceAdmin]

    def get(self, request):
        data = [{
            "id": str(d.id),
            "gateway": d.payment_intent.gateway,
            "provider_dispute_id": d.provider_dispute_id,
            "amount": d.amount,
            "reason": d.reason,
            "status": d.status,
            "evidence_due_by": d.evidence_due_by,
        } for d in PaymentDispute.objects.select_related("payment_intent").order_by("-created_at")]
        return Response({"results": data})
