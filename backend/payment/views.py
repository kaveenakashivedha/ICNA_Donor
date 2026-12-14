import stripe
import logging
from django.conf import settings
from django.views.decorators.csrf import csrf_exempt
from django.utils.decorators import method_decorator
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import AllowAny
from rest_framework import status
from core.permissions import IsDonor, IsFinanceAdmin

logger = logging.getLogger(__name__)

stripe.api_key = settings.STRIPE_SECRET_KEY


class CheckoutSessionView(APIView):
    """
    POST /api/v1/payments/checkout-session/
    Create a Stripe Checkout session. Returns the hosted URL.
    Card data never touches DRP servers (PCI SAQ A).
    """
    permission_classes = [IsDonor]

    def post(self, request):
        amount = request.data.get("amount")  # cents
        currency = request.data.get("currency", "cad")
        metadata = request.data.get("metadata", {})

        if not amount or not isinstance(amount, int) or amount <= 0:
            return Response({"error": "amount must be a positive integer (cents)"}, status=status.HTTP_400_BAD_REQUEST)

        try:
            session = stripe.checkout.Session.create(
                payment_method_types=["card"],
                mode="payment",
                line_items=[{
                    "price_data": {
                        "currency": currency,
                        "product_data": {"name": "Donation to ICNA"},
                        "unit_amount": amount,
                    },
                    "quantity": 1,
                }],
                metadata={
                    **metadata,
                    "donor_id": str(request.user.id),
                    "donor_email": request.user.email,
                },
                customer_email=request.user.email,
                success_url=f"{settings.FRONTEND_URL}/give/thank-you?session_id={{CHECKOUT_SESSION_ID}}",
                cancel_url=f"{settings.FRONTEND_URL}/give",
            )
            return Response({"checkout_url": session.url, "session_id": session.id})
        except stripe.StripeError as e:
            logger.error("Stripe checkout session creation failed: %s", e)
            return Response({"error": str(e)}, status=status.HTTP_502_BAD_GATEWAY)


@method_decorator(csrf_exempt, name="dispatch")
class StripeWebhookView(APIView):
    """
    POST /api/v1/payments/webhook/
    Processes Stripe events. Signature verified before any processing.
    """
    permission_classes = [AllowAny]

    def post(self, request):
        payload = request.body
        sig_header = request.META.get("HTTP_STRIPE_SIGNATURE", "")

        try:
            event = stripe.Webhook.construct_event(payload, sig_header, settings.STRIPE_WEBHOOK_SECRET)
        except (ValueError, stripe.SignatureVerificationError) as e:
            logger.warning("Stripe webhook signature verification failed: %s", e)
            return Response({"error": "invalid signature"}, status=status.HTTP_400_BAD_REQUEST)

        event_type = event["type"]
        logger.info("Stripe webhook received: %s", event_type)

        handlers = {
            "checkout.session.completed": self._handle_checkout_completed,
            "invoice.payment_failed": self._handle_payment_failed,
            "charge.refunded": self._handle_refunded,
            "charge.dispute.created": self._handle_dispute_created,
            "charge.dispute.updated": self._handle_dispute_updated,
        }

        handler = handlers.get(event_type)
        if handler:
            handler(event["data"]["object"])

        return Response({"received": True})

    def _handle_checkout_completed(self, session):
        from tasks.payment_tasks import process_payment_confirmed
        process_payment_confirmed.delay(
            payment_intent_id=session.get("payment_intent"),
            donor_id=session.get("metadata", {}).get("donor_id"),
            amount=session.get("amount_total"),
            currency=session.get("currency"),
            metadata=session.get("metadata", {}),
        )

    def _handle_payment_failed(self, invoice):
        # TODO: update payment intent status, notify donor
        pass

    def _handle_refunded(self, charge):
        # TODO: sync refund to donation record
        pass

    def _handle_dispute_created(self, dispute):
        from payment.models import PaymentDispute, PaymentIntent
        try:
            pi = PaymentIntent.objects.get(stripe_payment_intent_id=dispute["payment_intent"])
            PaymentDispute.objects.create(
                payment_intent=pi,
                stripe_dispute_id=dispute["id"],
                amount=dispute["amount"],
                reason=dispute.get("reason", ""),
                status=dispute["status"],
            )
        except PaymentIntent.DoesNotExist:
            logger.warning("Dispute for unknown payment_intent: %s", dispute.get("payment_intent"))

    def _handle_dispute_updated(self, dispute):
        from payment.models import PaymentDispute
        PaymentDispute.objects.filter(stripe_dispute_id=dispute["id"]).update(status=dispute["status"])


class RefundView(APIView):
    """
    POST /api/v1/payments/refunds/
    Finance Admin only. Idempotency key required.
    """
    permission_classes = [IsFinanceAdmin]

    def post(self, request):
        payment_intent_id = request.data.get("payment_intent_id")
        amount = request.data.get("amount")  # cents, None = full refund
        reason = request.data.get("reason", "requested_by_customer")
        idempotency_key = request.data.get("idempotency_key")

        if not payment_intent_id or not idempotency_key:
            return Response(
                {"error": "payment_intent_id and idempotency_key are required"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            refund_params = {"payment_intent": payment_intent_id, "reason": reason}
            if amount:
                refund_params["amount"] = amount

            refund = stripe.Refund.create(**refund_params, idempotency_key=idempotency_key)

            from payment.models import PaymentIntent, PaymentRefund
            pi = PaymentIntent.objects.get(stripe_payment_intent_id=payment_intent_id)
            PaymentRefund.objects.create(
                payment_intent=pi,
                stripe_refund_id=refund.id,
                amount=refund.amount,
                reason=reason,
                authorized_by_id=request.user.id,
                idempotency_key=idempotency_key,
            )
            return Response({"refund_id": refund.id, "amount": refund.amount, "status": refund.status})
        except stripe.StripeError as e:
            logger.error("Stripe refund failed: %s", e)
            return Response({"error": str(e)}, status=status.HTTP_502_BAD_GATEWAY)


class SubscriptionListView(APIView):
    """GET /api/v1/payments/subscriptions/"""
    permission_classes = [IsDonor]

    def get(self, request):
        from payment.models import RecurringSchedule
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
        from payment.models import PaymentDispute
        disputes = PaymentDispute.objects.select_related("payment_intent").order_by("-created_at")
        data = [{
            "id": str(d.id),
            "stripe_dispute_id": d.stripe_dispute_id,
            "amount": d.amount,
            "reason": d.reason,
            "status": d.status,
            "evidence_due_by": d.evidence_due_by,
        } for d in disputes]
        return Response({"results": data})
