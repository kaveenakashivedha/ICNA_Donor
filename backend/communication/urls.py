from django.urls import path

from .views import (
    MessageDetailView, MessageListView, MessageRetryView, MyMessagesView,
    TemplateDetailView, TemplateListView, TemplatePreviewView,
)

urlpatterns = [
    path("mine/", MyMessagesView.as_view(), name="my-messages"),
    path("templates/", TemplateListView.as_view(), name="template-list"),
    path("templates/<str:key>/", TemplateDetailView.as_view(), name="template-detail"),
    path("templates/<str:key>/preview/", TemplatePreviewView.as_view(), name="template-preview"),
    path("messages/", MessageListView.as_view(), name="message-list"),
    path("messages/<uuid:message_id>/", MessageDetailView.as_view(), name="message-detail"),
    path("messages/<uuid:message_id>/retry/", MessageRetryView.as_view(), name="message-retry"),
]
