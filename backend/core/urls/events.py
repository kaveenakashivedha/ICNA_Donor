from django.urls import path

from core.views.volunteer import EventCalendarView, EventDetailView, EventListView

urlpatterns = [
    path("", EventCalendarView.as_view(), name="event-calendar"),
    path("manage/", EventListView.as_view(), name="event-list"),
    path("manage/<uuid:event_id>/", EventDetailView.as_view(), name="event-detail"),
]
