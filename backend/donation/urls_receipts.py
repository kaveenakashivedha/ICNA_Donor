from django.urls import path

from .views_receipts import (
    BatchListView, GiftView, IssuerDetailView, IssuerListView, MyReceiptsView, ReceiptDetailView, ReceiptFileView,
    ReceiptLedgerView, ReplaceView, VoidView, WaitingView,
)

urlpatterns = [
    path("", MyReceiptsView.as_view(), name="my-receipts"),
    path("<uuid:receipt_id>/file/", ReceiptFileView.as_view(), name="receipt-file"),
    # Finance
    path("waiting/", WaitingView.as_view(), name="receipt-waiting"),
    path("gifts/<uuid:donation_id>/", GiftView.as_view(), name="receipt-gift"),
    path("ledger/", ReceiptLedgerView.as_view(), name="receipt-ledger"),
    path("ledger/<uuid:receipt_id>/", ReceiptDetailView.as_view(), name="receipt-detail"),
    path("ledger/<uuid:receipt_id>/void/", VoidView.as_view(), name="receipt-void"),
    path("ledger/<uuid:receipt_id>/replace/", ReplaceView.as_view(), name="receipt-replace"),
    path("batches/", BatchListView.as_view(), name="receipt-batches"),
    path("issuers/", IssuerListView.as_view(), name="receipt-issuers"),
    path("issuers/<uuid:issuer_id>/", IssuerDetailView.as_view(), name="receipt-issuer"),
]
