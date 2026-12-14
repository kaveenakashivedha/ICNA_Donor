from django.urls import path

from .views import (
    CheckoutSessionView, PaymentMethodsView, PaymentStatusView,
    SubscriptionCardView, SubscriptionDetailView, SubscriptionListView, WebhookView,
)
from .views_finance import (
    DisputeListView, PaymentDetailView, PaymentListView, ReconciliationResolveView,
    ReconciliationView, RefundView, ScheduleCancelView, ScheduleListView,
)

urlpatterns = [
    path("checkout-session/", CheckoutSessionView.as_view(), name="checkout-session"),
    path("methods/", PaymentMethodsView.as_view(), name="payment-methods"),
    path("webhook/", WebhookView.as_view(), {"gateway": "stripe"}, name="stripe-webhook"),
    path("webhook/paypal/", WebhookView.as_view(), {"gateway": "paypal"}, name="paypal-webhook"),
    path("subscriptions/", SubscriptionListView.as_view(), name="subscriptions"),
    path("subscriptions/<uuid:schedule_id>/", SubscriptionDetailView.as_view(), name="subscription-detail"),
    path("subscriptions/<uuid:schedule_id>/card/", SubscriptionCardView.as_view(), name="subscription-card"),
    # Finance
    path("received/", PaymentListView.as_view(), name="payments-received"),
    path("received/<uuid:payment_id>/", PaymentDetailView.as_view(), name="payment-detail"),
    path("refunds/", RefundView.as_view(), name="refunds"),
    path("disputes/", DisputeListView.as_view(), name="disputes"),
    path("recurring/", ScheduleListView.as_view(), name="recurring"),
    path("recurring/<uuid:schedule_id>/cancel/", ScheduleCancelView.as_view(), name="recurring-cancel"),
    path("reconciliation/", ReconciliationView.as_view(), name="reconciliation"),
    path("reconciliation/<uuid:entry_id>/resolve/", ReconciliationResolveView.as_view(), name="reconciliation-resolve"),
    path("<uuid:payment_id>/", PaymentStatusView.as_view(), name="payment-status"),
]
