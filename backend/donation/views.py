from django.db.models import F, Sum
from rest_framework import serializers
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from core.permissions import IsDonor, IsFinanceAdmin
from donation.models import Donation
from donation.options import DESIGNATION_OPTIONS
from donation.services import COUNTED, all_donations, cents, donor_donations, giving_summary, serialize_donation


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


class LedgerFilter(serializers.Serializer):
    q = serializers.CharField(required=False, allow_blank=True, default="")
    status = serializers.ChoiceField(choices=Donation.Status.choices, required=False, allow_blank=True, default="")
    channel = serializers.ChoiceField(choices=Donation.Channel.choices, required=False, allow_blank=True, default="")


class DonationLedgerView(APIView):
    """GET /api/v1/donations/ledger/?q=&status=&channel=&page= — every donation, for Finance."""

    permission_classes = [IsFinanceAdmin]

    def get(self, request):
        filters = LedgerFilter(data=request.query_params)
        filters.is_valid(raise_exception=True)
        f = filters.validated_data
        donations = all_donations(f["q"], f["status"], f["channel"])
        total = donations.filter(status__in=COUNTED).aggregate(t=Sum(F("amount") - F("refunded_amount")))["t"]
        paginator = PageNumberPagination()
        page = paginator.paginate_queryset(donations, request, view=self)
        response = paginator.get_paginated_response([{
            **serialize_donation(d),
            "donor_name": d.donor_name,
            "donor_email": d.donor_email,
            "payment_id": str(d.payment_intent_id) if d.payment_intent_id else None,
        } for d in page])
        response.data["total_cents"] = cents(total)
        return response


class DonationSummaryView(APIView):
    """GET /api/v1/donations/summary/?year="""

    permission_classes = [IsDonor]

    def get(self, request):
        return Response(giving_summary(request.user.id, requested_year(request)))


class DesignationOptionsView(APIView):
    """GET /api/v1/donations/options/ — choices for the donation form."""

    def get(self, request):
        return Response(DESIGNATION_OPTIONS)
