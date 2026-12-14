from django.urls import path
from core.views.campaigns import CampaignListView, OrganizationListView

urlpatterns = [
    path("", CampaignListView.as_view(), name="campaign-list"),
    path("organizations/", OrganizationListView.as_view(), name="organization-list"),
]
