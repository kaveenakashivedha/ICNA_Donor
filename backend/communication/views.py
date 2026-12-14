from django.db import transaction
from django.http import Http404
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.exceptions import ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from communication import services
from communication.catalog import CATALOG
from communication.models import MessageQueue, MessageTemplate
from communication.providers import is_connected
from communication.rendering import render, to_html, unknown_variables
from core.audit import record_audit
from core.exceptions import Conflict
from core.permissions import IsDonor, IsPortalAdmin


# --- Templates ---


def serialize_template(email_type, own):
    return {
        "key": email_type.key,
        "name": email_type.name,
        "description": email_type.description,
        "subject": own.subject if own else email_type.subject,
        "body": own.body if own else email_type.body,
        "variables": list(email_type.variables),
        "changed": bool(own),
        "updated_at": own.updated_at if own else None,
    }


class WordingSerializer(serializers.Serializer):
    subject = serializers.CharField(max_length=200)
    body = serializers.CharField(max_length=5000)


class TemplateView(APIView):
    permission_classes = [IsPortalAdmin]

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        self.email_type = CATALOG.get(kwargs.get("key"))
        if "key" in kwargs and not self.email_type:
            raise Http404

    def wording(self):
        serializer = WordingSerializer(data=self.request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        unknown = unknown_variables(self.email_type, data["subject"], data["body"])
        if unknown:
            raise ValidationError({"detail": f"This email cannot use {{{{ {unknown[0]} }}}}. Choose from the listed values."})
        return data


class TemplateListView(TemplateView):
    """GET /api/v1/communications/templates/"""

    def get(self, request):
        own = {t.key: t for t in MessageTemplate.objects.all()}
        return Response({"results": [serialize_template(e, own.get(e.key)) for e in CATALOG.values()]})


class TemplateDetailView(TemplateView):
    """PUT /api/v1/communications/templates/{key}/ — new wording. DELETE goes back to the standard wording."""

    @transaction.atomic
    def put(self, request, key):
        data, before = self.wording(), services.wording(key)
        own, _ = MessageTemplate.objects.update_or_create(key=key, defaults={**data, "updated_by_id": request.user.id})
        record_audit(request, "template.changed", "message_template", key, {
            "before": {"subject": before[0], "body": before[1]}, "after": data,
        })
        return Response(serialize_template(self.email_type, own))

    @transaction.atomic
    def delete(self, request, key):
        if MessageTemplate.objects.filter(key=key).delete()[0]:
            record_audit(request, "template.reset", "message_template", key, {})
        return Response(status=status.HTTP_204_NO_CONTENT)


class TemplatePreviewView(TemplateView):
    """POST /api/v1/communications/templates/{key}/preview/ — the wording with example values. Saves nothing."""

    def post(self, request, key):
        data = self.wording()
        subject, body = render(data["subject"], data["body"], self.email_type.variables)
        return Response({"subject": subject, "html": to_html(body)})


# --- Delivery ---


def serialize_message(message):
    return {
        "id": str(message.id),
        "email": CATALOG[message.template_key].name if message.template_key in CATALOG else message.template_key,
        "recipient_email": message.recipient_email,
        "recipient_name": message.recipient_name,
        "subject": message.subject,
        "status": message.status,
        "attempt_count": message.attempt_count,
        "last_error": message.last_error,
        "created_at": message.created_at,
        "sent_at": message.sent_at,
    }


class MessageFilter(serializers.Serializer):
    q = serializers.CharField(required=False, allow_blank=True, default="")
    status = serializers.ChoiceField(choices=MessageQueue.MessageStatus.choices, required=False, allow_blank=True, default="")


class MessageListView(APIView):
    """GET /api/v1/communications/messages/?q=&status=&page="""

    permission_classes = [IsPortalAdmin]

    def get(self, request):
        filters = MessageFilter(data=request.query_params)
        filters.is_valid(raise_exception=True)
        messages = MessageQueue.objects.all()
        if filters.validated_data["q"]:
            messages = messages.filter(recipient_email__icontains=filters.validated_data["q"].strip())
        if filters.validated_data["status"]:
            messages = messages.filter(status=filters.validated_data["status"])
        paginator = PageNumberPagination()
        page = paginator.paginate_queryset(messages, request, view=self)
        response = paginator.get_paginated_response([serialize_message(m) for m in page])
        response.data["failed_count"] = MessageQueue.objects.filter(status="failed").count()
        response.data["connected"] = is_connected()
        return response


class MessageDetailView(APIView):
    """GET /api/v1/communications/messages/{id}/"""

    permission_classes = [IsPortalAdmin]

    def get(self, request, message_id):
        message = get_object_or_404(MessageQueue, id=message_id)
        return Response({
            **serialize_message(message),
            "html": to_html(message.body),
            "connected": is_connected(),
            "attempts": list(message.attempts.values("result", "error_detail", "attempted_at")[:20]),
        })


class MessageRetryView(APIView):
    """POST /api/v1/communications/messages/{id}/retry/"""

    permission_classes = [IsPortalAdmin]

    @transaction.atomic
    def post(self, request, message_id):
        get_object_or_404(MessageQueue, id=message_id)
        if not is_connected():
            raise Conflict("Email is not connected yet, so nothing can be sent.")
        message = services.retry(message_id)
        if not message:
            raise Conflict("This email is already sent or on its way.")
        record_audit(request, "message.retried", "message", message.id, {"recipient": message.recipient_email})
        return Response(serialize_message(message))


class MyMessagesView(APIView):
    """GET /api/v1/communications/mine/ — what the portal wrote to the signed-in donor."""

    permission_classes = [IsDonor]

    def get(self, request):
        messages = MessageQueue.objects.filter(recipient_id=request.user.id).exclude(template_key="finance_review")
        paginator = PageNumberPagination()
        page = paginator.paginate_queryset(messages, request, view=self)
        return paginator.get_paginated_response([
            {"id": str(m.id), "subject": m.subject, "body": m.body, "created_at": m.created_at} for m in page
        ])
