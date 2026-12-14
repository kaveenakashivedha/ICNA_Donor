import logging

from django.conf import settings
from django.contrib.auth.models import update_last_login
from django.db import IntegrityError, transaction
from django.http import Http404
from rest_framework import status
from rest_framework.exceptions import APIException, AuthenticationFailed, PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import RefreshToken

from core.dev_accounts import DEV_ACCOUNTS
from core.entra import EntraUnavailable, InvalidEntraToken, verify_entra_token
from core.models import DRPRole, PortalUser, UserRole
from core.views.donor import serialize_user

logger = logging.getLogger(__name__)


class ServiceUnavailable(APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE


class Conflict(APIException):
    status_code = status.HTTP_409_CONFLICT


def sign_in_response(user):
    if not user.is_active:
        raise PermissionDenied("This account has been deactivated.")
    refresh = RefreshToken.for_user(user)
    update_last_login(None, user)
    return Response({
        "access": str(refresh.access_token),
        "refresh": str(refresh),
        "user": serialize_user(user),
    })


class PublicAuthView(APIView):
    """No authentication, so an expired access token cannot block signing in or out."""

    authentication_classes = []
    permission_classes = [AllowAny]


class TokenExchangeView(PublicAuthView):
    """
    POST /api/v1/auth/token-exchange/  { "entra_token": "<Entra token>" }
    Exchange a Microsoft Entra token for a DRP session. New people become donors;
    staff roles are only ever granted by a Portal Administrator.
    """

    def post(self, request):
        token = request.data.get("entra_token")
        if not token or not isinstance(token, str):
            raise ValidationError({"detail": "entra_token is required"})
        try:
            identity = verify_entra_token(token)
        except EntraUnavailable as exc:
            raise ServiceUnavailable(str(exc)) from exc
        except InvalidEntraToken as exc:
            logger.warning("Entra token rejected: %s", exc)
            raise AuthenticationFailed("Microsoft sign-in could not be verified.") from exc

        # TODO (phase 7): match or create the Salesforce Contact on first sign-in
        return sign_in_response(self._resolve_user(identity))

    def _resolve_user(self, identity):
        user = PortalUser.objects.filter(entra_object_id=identity["object_id"]).first()
        if user:
            return user
        try:
            with transaction.atomic():
                user = PortalUser.objects.create_user(
                    identity["email"],
                    entra_object_id=identity["object_id"],
                    first_name=identity["first_name"],
                    last_name=identity["last_name"],
                )
                UserRole.objects.create(user=user, role=DRPRole.DONOR)
            return user
        except IntegrityError as exc:
            # Two first sign-ins at once are fine. Otherwise the email belongs to a different
            # identity, and linking by email alone could hand over someone else's account.
            user = PortalUser.objects.filter(entra_object_id=identity["object_id"]).first()
            if user:
                return user
            raise Conflict("This email is already linked to another account. Contact support.") from exc


class DevLoginView(PublicAuthView):
    """GET lists the test accounts, POST { "email" } signs in as one. Development only."""

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if not (settings.DEBUG and settings.DEV_LOGIN_ENABLED):
            raise Http404

    def get(self, request):
        return Response({"results": [
            {"email": email, "name": f"{first} {last}", "roles": roles}
            for email, (first, last, roles) in DEV_ACCOUNTS.items()
        ]})

    def post(self, request):
        email = request.data.get("email")
        if not isinstance(email, str) or email not in DEV_ACCOUNTS:
            raise ValidationError({"detail": "Unknown test account."})
        first, last, roles = DEV_ACCOUNTS[email]
        with transaction.atomic():
            user, created = PortalUser.objects.get_or_create(
                email=email, defaults={"first_name": first, "last_name": last}
            )
            if created:
                UserRole.objects.bulk_create([UserRole(user=user, role=role) for role in roles])
        return sign_in_response(user)


class SignOutView(PublicAuthView):
    """POST /api/v1/auth/sign-out/  { "refresh": "<refresh token>" }"""

    def post(self, request):
        try:
            RefreshToken(request.data.get("refresh")).blacklist()
        except TokenError:
            pass  # Already expired or signed out
        return Response(status=status.HTTP_204_NO_CONTENT)
