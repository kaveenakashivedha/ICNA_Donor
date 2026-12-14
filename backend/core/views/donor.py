from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status


def serialize_user(user):
    return {
        "id": str(user.id),
        "email": user.email,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "roles": sorted({r.role for r in user.roles.all()}),
        "sf_linked": hasattr(user, "sf_link"),
    }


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

