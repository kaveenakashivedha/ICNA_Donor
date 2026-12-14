from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status
from core.permissions import IsDonor, IsVolunteerCoordinator


class VolunteerJobListView(APIView):
    """GET /api/v1/volunteer/jobs/"""

    def get(self, request):
        # TODO: fetch volunteer jobs from Salesforce Volunteers package
        return Response({"results": [], "detail": "TODO"})


class VolunteerShiftListView(APIView):
    """GET /api/v1/volunteer/shifts/ — calendar view"""

    def get(self, request):
        return Response({"results": [], "detail": "TODO"})


class ShiftSignupView(APIView):
    """POST /api/v1/volunteer/shifts/{shift_id}/signup/"""
    permission_classes = [IsDonor]

    def post(self, request, shift_id):
        # TODO: write signup to Salesforce Volunteers; fire VolunteerShiftJoined event
        return Response({"detail": "TODO"}, status=status.HTTP_501_NOT_IMPLEMENTED)


class RosterView(APIView):
    """GET/PATCH /api/v1/volunteer/roster/ — Coordinator only"""
    permission_classes = [IsVolunteerCoordinator]

    def get(self, request):
        return Response({"results": [], "detail": "TODO"})

    def patch(self, request):
        return Response({"detail": "TODO"}, status=status.HTTP_501_NOT_IMPLEMENTED)


class VolunteerReportView(APIView):
    """GET /api/v1/volunteer/report/ — coverage and attendance"""
    permission_classes = [IsVolunteerCoordinator]

    def get(self, request):
        return Response({"detail": "TODO"})
