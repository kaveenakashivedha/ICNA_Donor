from django.urls import path
from .views import (
    CheckoutSessionView,
    DisputeListView,
    PaymentStatusView,
    RefundView,
    StripeWebhookView,
    SubscriptionListView,
)

urlpatterns = [
    path("checkout-session/", CheckoutSessionView.as_view(), name="checkout-session"),
    path("webhook/", StripeWebhookView.as_view(), name="stripe-webhook"),
    path("refunds/", RefundView.as_view(), name="refunds"),
    path("subscriptions/", SubscriptionListView.as_view(), name="subscriptions"),
    path("disputes/", DisputeListView.as_view(), name="disputes"),
    path("<uuid:payment_id>/", PaymentStatusView.as_view(), name="payment-status"),
]
