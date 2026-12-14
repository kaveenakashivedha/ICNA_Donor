from django.db.models import Q
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from core.models import DRPRole, NotificationPreference, PortalUser
from core.permissions import IsFinanceOrCoordinator
from core.services import PREFERENCES, preferences


def active_donors():
    return PortalUser.objects.filter(is_active=True, roles__role=DRPRole.DONOR).distinct()


def find_donor(user_id):
    return active_donors().filter(id=user_id).first()


def serialize_user(user):
    return {
        "id": str(user.id),
        "email": user.email,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "roles": sorted({r.role for r in user.roles.all()}),
        "sf_linked": hasattr(user, "sf_link"),
    }


class DonorSearchView(APIView):
    """
    GET /api/v1/donor/search/?q= — Finance picks who gave, and coordinators who volunteers.
    Finds portal donors. TODO (phase 7): search Salesforce Contacts too.
    """

    permission_classes = [IsFinanceOrCoordinator]

    def get(self, request):
        words = request.query_params.get("q", "").split()
        donors = active_donors().order_by("email") if words else PortalUser.objects.none()
        for word in words:
            donors = donors.filter(
                Q(email__icontains=word) | Q(first_name__icontains=word) | Q(last_name__icontains=word)
            )
        results = [{"id": str(d.id), "name": d.full_name, "email": d.email} for d in donors[:10]]
        return Response({"results": results})


ADDRESS_FIELDS = ("street", "city", "province", "postal_code", "country")


class ProfileSerializer(serializers.ModelSerializer):
    """The name and address printed on tax receipts."""

    class Meta:
        model = PortalUser
        fields = ("first_name", "last_name", *ADDRESS_FIELDS)
        extra_kwargs = {name: {"allow_blank": False} for name in ("first_name", "last_name", *ADDRESS_FIELDS)}


def serialize_profile(user):
    return {**serialize_user(user), **{name: getattr(user, name) for name in ADDRESS_FIELDS}}


class DonorProfileView(APIView):
    """GET, PATCH /api/v1/donor/profile/"""

    def get(self, request):
        return Response(serialize_profile(request.user))

    def patch(self, request):
        serializer = ProfileSerializer(request.user, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serialize_profile(request.user))


class PreferencesSerializer(serializers.ModelSerializer):
    class Meta:
        model = NotificationPreference
        fields = PREFERENCES


class NotificationPreferencesView(APIView):
    """GET, PATCH /api/v1/donor/notification-preferences/"""

    def get(self, request):
        return Response(preferences(request.user))

    def patch(self, request):
        own, _ = NotificationPreference.objects.get_or_create(user=request.user)
        serializer = PreferencesSerializer(own, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(preferences(request.user))
