from django.urls import path
from core.views.volunteer import (
    VolunteerJobListView, VolunteerShiftListView,
    ShiftSignupView, RosterView, VolunteerReportView,
)

urlpatterns = [
    path("jobs/", VolunteerJobListView.as_view(), name="volunteer-jobs"),
    path("shifts/", VolunteerShiftListView.as_view(), name="volunteer-shifts"),
    path("shifts/<str:shift_id>/signup/", ShiftSignupView.as_view(), name="shift-signup"),
    path("roster/", RosterView.as_view(), name="volunteer-roster"),
    path("report/", VolunteerReportView.as_view(), name="volunteer-report"),
]
