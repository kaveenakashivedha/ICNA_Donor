from django.urls import path
from core.views.donor import DonorProfileView, DonorSearchView, NotificationPreferencesView
from core.views.users import UserDetailView, UserListView

urlpatterns = [
    path("profile/", DonorProfileView.as_view(), name="donor-profile"),
    path("search/", DonorSearchView.as_view(), name="donor-search"),
    path("notification-preferences/", NotificationPreferencesView.as_view(), name="notification-prefs"),
    path("management/", UserListView.as_view(), name="user-management"),
    path("management/<uuid:user_id>/", UserDetailView.as_view(), name="user-management-detail"),
]
