from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from core.audit import record_audit
from core.exceptions import Conflict
from core.permissions import IsPortalAdmin
from donation import options
from donation.models import DesignationOption


class NameField(serializers.CharField):
    def __init__(self, **kwargs):
        super().__init__(max_length=80, **kwargs)

    def to_internal_value(self, data):
        return " ".join(super().to_internal_value(data).split())


class NewOptionSerializer(serializers.Serializer):
    field = serializers.ChoiceField(choices=DesignationOption.Field.choices)
    name = NameField()


class OptionChangeSerializer(serializers.Serializer):
    name = NameField(required=False)
    is_active = serializers.BooleanField(required=False)


class MoveSerializer(serializers.Serializer):
    direction = serializers.ChoiceField(choices=["up", "down"])


def checked(serializer_class, request):
    serializer = serializer_class(data=request.data)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


def serialize(option):
    return {"id": str(option.id), "field": option.field, "name": option.name, "is_active": option.is_active}


class PreferenceListView(APIView):
    """GET, POST /api/v1/donations/preferences/ — the donation preference lists, hidden choices included."""

    permission_classes = [IsPortalAdmin]

    def get(self, request):
        lists = {field: [] for field in DesignationOption.Field.values}
        for option in DesignationOption.objects.all():
            lists[option.field].append(serialize(option))
        return Response({"results": [
            {"field": field, "label": label, "options": lists[field]} for field, label in DesignationOption.Field.choices
        ]})

    def post(self, request):
        data = checked(NewOptionSerializer, request)
        with transaction.atomic(using="donation"):
            try:
                option = options.add_option(data["field"], data["name"])
            except options.OptionConflict as exc:
                raise Conflict(str(exc)) from exc
            record_audit(request, "donation_preference.added", "donation_preference", option.id, serialize(option))
        return Response(serialize(option), status=status.HTTP_201_CREATED)


class PreferenceDetailView(APIView):
    """PATCH /api/v1/donations/preferences/{id}/ — rename, hide or show again. Gifts already made do not change."""

    permission_classes = [IsPortalAdmin]

    def patch(self, request, option_id):
        option = get_object_or_404(DesignationOption, id=option_id)
        data = checked(OptionChangeSerializer, request)
        with transaction.atomic(using="donation"):
            before = serialize(option)
            try:
                option = options.change_option(option, **data)
            except options.OptionConflict as exc:
                raise Conflict(str(exc)) from exc
            if serialize(option) != before:
                record_audit(request, "donation_preference.changed", "donation_preference", option.id, {
                    "before": before, "after": serialize(option),
                })
        return Response(serialize(option))


class PreferenceMoveView(APIView):
    """POST /api/v1/donations/preferences/{id}/move/  { "direction": "up" | "down" }"""

    permission_classes = [IsPortalAdmin]

    def post(self, request, option_id):
        option = get_object_or_404(DesignationOption, id=option_id)
        direction = checked(MoveSerializer, request)["direction"]
        with transaction.atomic(using="donation"):
            if options.move_option(option, -1 if direction == "up" else 1):
                record_audit(request, "donation_preference.moved", "donation_preference", option.id, {
                    "field": option.field, "name": option.name, "direction": direction,
                })
        return Response(serialize(option))
