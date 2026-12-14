from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status


class CampaignListView(APIView):
    """GET /api/v1/campaigns/ — active campaigns from Salesforce (cached)."""

    def get(self, request):
        # TODO: read from Salesforce via simple-salesforce, cache with Django cache
        return Response({"results": [], "detail": "TODO: fetch from Salesforce"})


class OrganizationListView(APIView):
    """GET /api/v1/campaigns/organizations/ — organizations donor can donate to."""

    def get(self, request):
        # TODO: read from Salesforce Accounts
        return Response({"results": [], "detail": "TODO: fetch from Salesforce"})
