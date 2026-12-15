import logging
from contextlib import contextmanager

from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from core.permissions import IsDonor
from donation.options import DESIGNATION_OPTIONS
from payment import recurring
from payment.gateways import (
    GATEWAYS,
    GatewayError, GatewayNotConfigured, GatewayRefused, InvalidWebhook, configured_gateways, get_gateway,
)
from payment.models import Gateway, PaymentIntent, RecurringSchedule
from payment.services import refresh_payment, start_checkout
from payment.webhooks import process_webhook

logger = logging.getLogger(__name__)


class PaymentUnavailable(APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE


class Conflict(APIException):
    status_code = status.HTTP_409_CONFLICT


@contextmanager
def gateway_answers():
    try:
        yield
    except GatewayNotConfigured as exc:
        raise PaymentUnavailable("Online payments are not set up yet.") from exc
    except GatewayError as exc:
        logger.error("Checkout could not be started: %s", exc)
        raise PaymentUnavailable("The payment could not be started. Please try again.") from exc


class PaymentMethodsView(APIView):
    """
    GET /api/v1/payments/methods/ — every payment service planned for the portal, and whether donors
    can use it now. Recurring gifts are always by card.
    """

    permission_classes = [IsDonor]

    def get(self, request):
        ready = configured_gateways()
        return Response({"results": [
            {
                "id": name,
                "name": GATEWAYS[name].label if name in GATEWAYS else label,
                "available": name in ready,
                "recurring": name == Gateway.STRIPE,
            }
            for name, label in Gateway.choices
        ]})


class CheckoutSerializer(serializers.Serializer):
    gateway = serializers.ChoiceField(choices=list(GATEWAYS), required=False, default=Gateway.STRIPE)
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
        amount, gateway = designation.pop("amount"), designation.pop("gateway")
        with gateway_answers():
            payment, url = start_checkout(
                donor=request.user, amount=amount, designation=designation, gateway=gateway
            )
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


class WebhookView(APIView):
    """POST /api/v1/payments/webhook/ (Stripe) and webhook/paypal/ — verified before anything else."""

    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request, gateway):
        try:
            message = get_gateway(gateway).read_webhook(request.body, request.headers)
        except GatewayError as exc:
            logger.error("%s webhook could not be read: %s", gateway, exc)
            raise PaymentUnavailable("This message cannot be handled now.") from exc
        except InvalidWebhook as exc:
            logger.warning("%s webhook rejected: %s", gateway, exc)
            raise ValidationError({"detail": "invalid signature"}) from exc
        try:
            process_webhook(gateway, message)
        except Exception:
            logger.exception("%s webhook %s failed", gateway, message.event_id)
            # An error response makes the gateway send the event again later
            return Response({"received": False}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
        return Response({"received": True})


class ScheduleSerializer(CheckoutSerializer):
    gateway = None  # Always by card
    frequency = serializers.ChoiceField(choices=RecurringSchedule.Frequency.choices)


def change_schedule(change):
    """Run a change to a recurring gift, turning problems into clear answers."""
    try:
        return change()
    except recurring.ScheduleConflict as exc:
        raise Conflict(str(exc)) from exc
    except GatewayRefused as exc:
        raise Conflict(f"The payment service refused this: {exc}") from exc
    except GatewayError as exc:
        logger.error("Recurring gift could not be changed: %s", exc)
        raise PaymentUnavailable("The payment service is not answering. Please try again.") from exc


class DonorScheduleView(APIView):
    permission_classes = [IsDonor]

    def own(self, schedule_id):
        return get_object_or_404(RecurringSchedule, id=schedule_id, donor_id=self.request.user.id)


class SubscriptionListView(DonorScheduleView):
    """
    GET /api/v1/payments/subscriptions/ — the donor's recurring gifts.
    POST — start one. Returns the address of the gateway's payment page.
    """

    def get(self, request):
        schedules = recurring.started(RecurringSchedule.objects.filter(donor_id=request.user.id))
        return Response({"results": [recurring.serialize_schedule(s) for s in schedules]})

    def post(self, request):
        serializer = ScheduleSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        designation = dict(serializer.validated_data)
        amount, frequency = designation.pop("amount"), designation.pop("frequency")
        with gateway_answers():
            schedule, url = recurring.start_schedule(
                donor=request.user, amount=amount, frequency=frequency, designation=designation
            )
        return Response({"schedule_id": str(schedule.id), "checkout_url": url}, status=status.HTTP_201_CREATED)


class ScheduleChangeSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=["change_amount", "pause", "resume", "cancel"])
    amount = serializers.IntegerField(min_value=100, max_value=99_999_999, required=False)

    def validate(self, data):
        if data["action"] == "change_amount" and "amount" not in data:
            raise ValidationError({"detail": "Enter the new amount."})
        return data


class SubscriptionDetailView(DonorScheduleView):
    """
    GET /api/v1/payments/subscriptions/{id}/ — checks the gateway, in case its webhook is late.
    PATCH { "action": "change_amount" | "pause" | "resume" | "cancel", "amount": cents }
    """

    def get(self, request, schedule_id):
        schedule = self.own(schedule_id)
        try:
            schedule = recurring.refresh_schedule(schedule.id)
        except Exception:
            logger.exception("Could not refresh recurring gift %s", schedule.id)
        return Response(recurring.serialize_schedule(schedule))

    def patch(self, request, schedule_id):
        schedule = self.own(schedule_id)
        serializer = ScheduleChangeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        action = serializer.validated_data["action"]
        if action == "change_amount":
            change = lambda: recurring.change_amount(schedule, serializer.validated_data["amount"])
        else:
            change = lambda: getattr(recurring, action)(schedule)
        return Response(recurring.serialize_schedule(change_schedule(change)))


class SubscriptionCardView(DonorScheduleView):
    """
    POST /api/v1/payments/subscriptions/{id}/card/ — the address of a page to enter a new card.
    PUT { "session_id": "..." } — start using the card entered there.
    """

    def post(self, request, schedule_id):
        schedule = self.own(schedule_id)
        return Response({"checkout_url": change_schedule(lambda: recurring.start_card_change(schedule))})

    def put(self, request, schedule_id):
        schedule = self.own(schedule_id)
        session_id = str(request.data.get("session_id", ""))
        if not session_id.startswith("cs_"):
            raise ValidationError({"detail": "No new card was saved."})
        change_schedule(lambda: recurring.apply_new_card(schedule.gateway, schedule.id, session_id))
        schedule.refresh_from_db()
        return Response(recurring.serialize_schedule(schedule))
