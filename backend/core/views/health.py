from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import AllowAny
from django.db import connections
from django.db.utils import OperationalError


class HealthView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        checks = {}
        for db_name in ["default", "donation", "payment"]:
            try:
                connections[db_name].ensure_connection()
                checks[db_name] = "ok"
            except OperationalError:
                checks[db_name] = "error"

        all_ok = all(v == "ok" for v in checks.values())
        return Response(
            {"status": "ok" if all_ok else "degraded", "databases": checks},
            status=200 if all_ok else 503,
        )
