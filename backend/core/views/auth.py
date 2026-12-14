from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import AllowAny
from rest_framework import status
import logging

logger = logging.getLogger(__name__)


class TokenExchangeView(APIView):
    """
    Accept Microsoft Entra OIDC access token, resolve or create DRP portal user,
    return DRP JWT + session context (user ID, roles, SF link status).

    POST /api/v1/auth/token-exchange/
    Body: { "entra_token": "<Entra access token>" }
    """
    permission_classes = [AllowAny]

    def post(self, request):
        entra_token = request.data.get("entra_token")
        if not entra_token:
            return Response({"error": "entra_token is required"}, status=status.HTTP_400_BAD_REQUEST)

        # TODO: validate Entra token (verify signature, issuer, audience)
        # TODO: extract email + object_id from token claims
        # TODO: get_or_create PortalUser by entra_object_id
        # TODO: run Salesforce Contact matching if first sign-in
        # TODO: return DRP JWT pair + user context
        return Response({"detail": "TODO: implement Entra token exchange"}, status=status.HTTP_501_NOT_IMPLEMENTED)


class SignOutView(APIView):
    """POST /api/v1/auth/sign-out/ — invalidate refresh token."""

    def post(self, request):
        # TODO: blacklist refresh token (djangorestframework-simplejwt token blacklist)
        return Response({"detail": "signed out"}, status=status.HTTP_200_OK)
