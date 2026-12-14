from rest_framework.response import Response
from rest_framework.views import APIView

from core.permissions import IsDonor
from donation.services import dashboard_giving


class DashboardView(APIView):
    """
    GET /api/v1/dashboard/ — one response for the whole donor dashboard.
    Recurring giving is added in phase 5, campaigns in phase 7 and events in phase 8.
    """

    permission_classes = [IsDonor]

    def get(self, request):
        return Response(dashboard_giving(request.user.id))
