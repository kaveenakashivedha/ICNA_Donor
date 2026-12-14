from django.urls import path

from core.views.volunteer import (
    JobDetailView, JobListView, MyVolunteeringView, ReportView, RosterMemberView, RosterView, ShiftCalendarView,
    ShiftDetailView, SignupView,
)

urlpatterns = [
    path("", MyVolunteeringView.as_view(), name="my-volunteering"),
    path("shifts/<uuid:shift_id>/signup/", SignupView.as_view(), name="shift-signup"),
    # Coordinators
    path("manage/", JobListView.as_view(), name="volunteer-jobs"),
    path("manage/calendar/", ShiftCalendarView.as_view(), name="volunteer-calendar"),
    path("manage/report/", ReportView.as_view(), name="volunteer-report"),
    path("manage/jobs/<uuid:job_id>/", JobDetailView.as_view(), name="volunteer-job"),
    path("manage/shifts/<uuid:shift_id>/", ShiftDetailView.as_view(), name="volunteer-shift"),
    path("manage/shifts/<uuid:shift_id>/roster/", RosterView.as_view(), name="volunteer-roster"),
    path("manage/shifts/<uuid:shift_id>/roster/<uuid:signup_id>/", RosterMemberView.as_view(), name="roster-member"),
]
