from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.exceptions import ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from core.models import AuditEvent, DRPRole, PortalUser, UserRole
from core.permissions import IsPortalAdmin
from core.views.donor import serialize_user


def serialize_managed_user(user):
    return {**serialize_user(user), "is_active": user.is_active, "last_login": user.last_login}


class UserListView(APIView):
    """GET /api/v1/donor/management/?search=&page= — Portal Administrator only."""

    permission_classes = [IsPortalAdmin]

    def get(self, request):
        users = PortalUser.objects.prefetch_related("roles").select_related("sf_link").order_by("email")
        for word in request.query_params.get("search", "").split():
            users = users.filter(
                Q(email__icontains=word) | Q(first_name__icontains=word) | Q(last_name__icontains=word)
            )
        paginator = PageNumberPagination()
        page = paginator.paginate_queryset(users, request, view=self)
        return paginator.get_paginated_response([serialize_managed_user(u) for u in page])


class UserUpdateSerializer(serializers.Serializer):
    roles = serializers.ListField(child=serializers.ChoiceField(choices=DRPRole.choices), required=False)
    is_active = serializers.BooleanField(required=False)


class UserDetailView(APIView):
    """PATCH /api/v1/donor/management/<id>/  { "roles": [...], "is_active": bool }"""

    permission_classes = [IsPortalAdmin]

    @transaction.atomic
    def patch(self, request, user_id):
        serializer = UserUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        changes = serializer.validated_data
        user = get_object_or_404(PortalUser.objects.select_for_update(), id=user_id)

        before = {"roles": sorted(user.get_roles()), "is_active": user.is_active}
        roles = set(changes.get("roles", before["roles"]))
        is_active = changes.get("is_active", user.is_active)

        if user == request.user and (DRPRole.PORTAL_ADMIN not in roles or not is_active):
            raise ValidationError({"detail": "You cannot remove your own administrator access."})

        user.roles.exclude(role__in=roles).delete()
        for role in roles - set(before["roles"]):
            UserRole.objects.create(user=user, role=role, assigned_by=request.user)
        if is_active != user.is_active:
            user.is_active = is_active
            user.save(update_fields=["is_active", "updated_at"])

        after = {"roles": sorted(roles), "is_active": is_active}
        if after != before:
            AuditEvent.objects.create(
                user=request.user,
                action="user.access_changed",
                resource_type="portal_user",
                resource_id=str(user.id),
                metadata={"before": before, "after": after},
                ip_address=request.META.get("REMOTE_ADDR") or None,
            )
        return Response(serialize_managed_user(user))
