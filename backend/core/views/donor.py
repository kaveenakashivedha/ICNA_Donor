from django.db.models import Q
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status

from core.models import DRPRole, PortalUser
from core.permissions import IsFinanceAdmin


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
    GET /api/v1/donor/search/?q= — Finance picks the donor an offline gift belongs to.
    Finds portal donors. TODO (phase 7): search Salesforce Contacts too.
    """

    permission_classes = [IsFinanceAdmin]

    def get(self, request):
        words = request.query_params.get("q", "").split()
        donors = active_donors().order_by("email") if words else PortalUser.objects.none()
        for word in words:
            donors = donors.filter(
                Q(email__icontains=word) | Q(first_name__icontains=word) | Q(last_name__icontains=word)
            )
        results = [{"id": str(d.id), "name": d.full_name, "email": d.email} for d in donors[:10]]
        return Response({"results": results})


class DonorProfileView(APIView):
    """GET/PATCH /api/v1/donor/profile/"""

    def get(self, request):
        return Response(serialize_user(request.user))

    def patch(self, request):
        # TODO: update first_name, last_name, consent preferences
        return Response({"detail": "TODO"}, status=status.HTTP_501_NOT_IMPLEMENTED)


class NotificationPreferencesView(APIView):
    """GET/PATCH /api/v1/donor/notification-preferences/"""

    def get(self, request):
        # TODO: return notification preferences
        return Response({"detail": "TODO"}, status=status.HTTP_501_NOT_IMPLEMENTED)

    def patch(self, request):
        # TODO: update preferences
        return Response({"detail": "TODO"}, status=status.HTTP_501_NOT_IMPLEMENTED)

