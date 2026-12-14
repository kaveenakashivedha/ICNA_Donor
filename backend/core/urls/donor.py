from django.urls import path
from core.views.donor import DonorProfileView, NotificationPreferencesView, UserManagementView

urlpatterns = [
    path("profile/", DonorProfileView.as_view(), name="donor-profile"),
    path("notification-preferences/", NotificationPreferencesView.as_view(), name="notification-prefs"),
    path("management/", UserManagementView.as_view(), name="user-management"),
]
