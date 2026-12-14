from django.urls import path

from .views import DesignationOptionsView, DonationListView, DonationSummaryView

urlpatterns = [
    path("", DonationListView.as_view(), name="donation-list"),
    path("summary/", DonationSummaryView.as_view(), name="donation-summary"),
    path("options/", DesignationOptionsView.as_view(), name="donation-options"),
]
