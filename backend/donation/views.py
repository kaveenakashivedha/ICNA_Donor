from rest_framework import serializers
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from core.permissions import IsDonor
from donation.options import DESIGNATION_OPTIONS
from donation.services import donor_donations, giving_summary, serialize_donation


class YearFilter(serializers.Serializer):
    year = serializers.IntegerField(min_value=1900, max_value=2200, required=False)


def requested_year(request):
    serializer = YearFilter(data=request.query_params)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data.get("year")


class DonationListView(APIView):
    """GET /api/v1/donations/?year=&page= — the signed-in donor's own gifts, newest first."""

    permission_classes = [IsDonor]

    def get(self, request):
        paginator = PageNumberPagination()
        donations = donor_donations(request.user.id, requested_year(request))
        page = paginator.paginate_queryset(donations, request, view=self)
        return paginator.get_paginated_response([serialize_donation(d) for d in page])


class DonationSummaryView(APIView):
    """GET /api/v1/donations/summary/?year="""

    permission_classes = [IsDonor]

    def get(self, request):
        return Response(giving_summary(request.user.id, requested_year(request)))


class DesignationOptionsView(APIView):
    """GET /api/v1/donations/options/ — choices for the donation form."""

    def get(self, request):
        return Response(DESIGNATION_OPTIONS)
