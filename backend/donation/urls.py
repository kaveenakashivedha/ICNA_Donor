from django.urls import path

from .views import DesignationOptionsView, DonationLedgerView, DonationListView, DonationSummaryView
from .views_offline import (
    MyOfflineCancelView, MyOfflineDetailView, MyOfflineListView, ProofView,
    ReviewApproveView, ReviewCancelView, ReviewDetailView, ReviewListView, ReviewReturnView,
)
from .views_options import PreferenceDetailView, PreferenceListView, PreferenceMoveView

urlpatterns = [
    path("", DonationListView.as_view(), name="donation-list"),
    path("summary/", DonationSummaryView.as_view(), name="donation-summary"),
    path("options/", DesignationOptionsView.as_view(), name="donation-options"),
    # Portal administrators edit those choices here
    path("preferences/", PreferenceListView.as_view(), name="preference-list"),
    path("preferences/<uuid:option_id>/", PreferenceDetailView.as_view(), name="preference-detail"),
    path("preferences/<uuid:option_id>/move/", PreferenceMoveView.as_view(), name="preference-move"),
    path("ledger/", DonationLedgerView.as_view(), name="donation-ledger"),
    # Offline giving: {kind} is gifts or pledges
    path("offline/<str:kind>/", MyOfflineListView.as_view(), name="offline-list"),
    path("offline/<str:kind>/<uuid:record_id>/", MyOfflineDetailView.as_view(), name="offline-detail"),
    path("offline/<str:kind>/<uuid:record_id>/cancel/", MyOfflineCancelView.as_view(), name="offline-cancel"),
    path("review/<str:kind>/", ReviewListView.as_view(), name="review-list"),
    path("review/<str:kind>/<uuid:record_id>/", ReviewDetailView.as_view(), name="review-detail"),
    path("review/<str:kind>/<uuid:record_id>/approve/", ReviewApproveView.as_view(), name="review-approve"),
    path("review/<str:kind>/<uuid:record_id>/cancel/", ReviewCancelView.as_view(), name="review-cancel"),
    path("review/<str:kind>/<uuid:record_id>/return/", ReviewReturnView.as_view(), name="review-return"),
    path("proof/<uuid:record_id>/", ProofView.as_view(), name="offline-proof"),
]
