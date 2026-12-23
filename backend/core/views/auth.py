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
from core import entra
from core.entra import EntraUnavailable, InvalidEntraToken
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


class EntraSignInView(PublicAuthView):
    """
    Turns a verified Microsoft identity into a DRP session. New people become donors;
    staff roles are only ever granted by a Portal Administrator.
    """

    def sign_in(self, get_identity):
        try:
            identity = get_identity()
        except EntraUnavailable as exc:
            raise ServiceUnavailable(str(exc)) from exc
        except InvalidEntraToken as exc:
            logger.warning("Entra sign-in rejected: %s", exc)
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


class TokenExchangeView(EntraSignInView):
    """POST /api/v1/auth/token-exchange/  { "entra_token": "<Entra token>" }"""

    def post(self, request):
        token = request.data.get("entra_token")
        if not token or not isinstance(token, str):
            raise ValidationError({"detail": "entra_token is required"})
        return self.sign_in(lambda: entra.verify_entra_token(token))


class EntraStartView(PublicAuthView):
    """
    GET says whether Microsoft sign-in is on. POST { "sign_up": bool } begins one: the portal
    keeps state, nonce and verifier in an httpOnly cookie and sends the browser to the url.
    """

    def get(self, request):
        enabled = entra.is_configured()
        return Response({"enabled": enabled, "sign_out_url": entra.sign_out_url() if enabled else None})

    def post(self, request):
        try:
            return Response(entra.start_sign_in(sign_up=request.data.get("sign_up") is True))
        except EntraUnavailable as exc:
            raise ServiceUnavailable(str(exc)) from exc


class EntraFinishView(EntraSignInView):
    """POST /api/v1/auth/entra/finish/  { "code", "verifier", "nonce" }"""

    def post(self, request):
        values = [request.data.get(key) for key in ("code", "verifier", "nonce")]
        if not all(value and isinstance(value, str) for value in values):
            raise ValidationError({"detail": "code, verifier and nonce are required"})
        return self.sign_in(lambda: entra.finish_sign_in(*values))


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
