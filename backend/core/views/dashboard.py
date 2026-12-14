from rest_framework.views import APIView
from rest_framework.response import Response

from core.permissions import IsDonor


class DashboardView(APIView):
    """
    GET /api/v1/dashboard/
    BFF aggregator — returns a single page-oriented response combining:
    - giving summary (YTD, prior year, recurring)
    - recent donations
    - active campaigns
    - upcoming events
    - volunteer activity
    """

    permission_classes = [IsDonor]

    def get(self, request):
        user = request.user
        # TODO: aggregate from donation service, core (campaigns/volunteer)
        # Each sub-query should degrade gracefully if a downstream call fails
        return Response({
            "donor": {
                "id": str(user.id),
                "name": user.full_name,
                "email": user.email,
            },
            "giving_current_year": None,   # TODO: fetch from donation service
            "giving_prior_year": None,     # TODO: fetch from donation service
            "recurring_giving": None,      # TODO: fetch from payment service
            "recent_donations": [],        # TODO
            "active_campaigns": [],        # TODO: fetch from Salesforce via Core
            "upcoming_events": [],         # TODO: fetch from Salesforce via Core
            "impact": None,               # TODO
        })
