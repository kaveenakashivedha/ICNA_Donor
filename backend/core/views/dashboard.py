from rest_framework.response import Response
from rest_framework.views import APIView

from core.permissions import IsDonor
from core.volunteering import next_shift, serialize_event, upcoming_events
from donation.services import dashboard_giving
from payment.recurring import recurring_summary


class DashboardView(APIView):
    """
    GET /api/v1/dashboard/ — one response for the whole donor dashboard.
    Campaigns are added in phase 7.
    """

    permission_classes = [IsDonor]

    def get(self, request):
        return Response({
            **dashboard_giving(request.user.id),
            "recurring": recurring_summary(request.user.id),
            "events": [serialize_event(e) for e in upcoming_events()[:3]],
            "next_shift": next_shift(request.user),
        })
