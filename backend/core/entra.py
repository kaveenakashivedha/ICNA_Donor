"""Sign-in and sign-up with Microsoft Entra External ID."""
import base64
import hashlib
import logging
import secrets
from functools import lru_cache
from urllib.parse import urlencode

import jwt
import requests
from django.conf import settings

logger = logging.getLogger(__name__)


class EntraUnavailable(Exception):
    """Entra is not configured, or its signing keys cannot be reached."""


class InvalidEntraToken(Exception):
    pass


@lru_cache(maxsize=1)
def _jwks_client(url):
    return jwt.PyJWKClient(url, timeout=10)


def is_configured():
    return bool(settings.ENTRA_TENANT_ID and settings.ENTRA_CLIENT_ID and settings.ENTRA_CLIENT_SECRET)


def _redirect_uri():
    return f"{settings.FRONTEND_URL.rstrip('/')}/auth/callback"


def start_sign_in(sign_up=False):
    """
    Microsoft's page to send the person to, and the one-time values the portal keeps in
    their browser. They prove that the answer belongs to the browser that asked.
    """
    if not is_configured():
        raise EntraUnavailable("Microsoft sign-in is not configured.")
    state, nonce, verifier = (secrets.token_urlsafe(48) for _ in range(3))
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    params = {
        "client_id": settings.ENTRA_CLIENT_ID,
        "response_type": "code",
        "response_mode": "query",
        "redirect_uri": _redirect_uri(),
        "scope": "openid profile email",
        "state": state,
        "nonce": nonce,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    }
    if sign_up:
        params["prompt"] = "create"  # Opens on "create account" instead of "sign in"
    return {
        "url": f"{settings.ENTRA_AUTHORITY}/oauth2/v2.0/authorize?{urlencode(params)}",
        "state": state,
        "nonce": nonce,
        "verifier": verifier,
    }


def finish_sign_in(code, verifier, nonce):
    """Trade the one-time code for a token, and return the verified identity."""
    if not is_configured():
        raise EntraUnavailable("Microsoft sign-in is not configured.")
    try:
        response = requests.post(
            f"{settings.ENTRA_AUTHORITY}/oauth2/v2.0/token",
            data={
                "client_id": settings.ENTRA_CLIENT_ID,
                "client_secret": settings.ENTRA_CLIENT_SECRET,
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": _redirect_uri(),
                "code_verifier": verifier,
            },
            timeout=10,
        )
        body = response.json()
    except (requests.RequestException, ValueError) as exc:
        raise EntraUnavailable("Microsoft sign-in is temporarily unavailable.") from exc
    if response.status_code >= 500:
        raise EntraUnavailable("Microsoft sign-in is temporarily unavailable.")
    if not response.ok or "id_token" not in body:
        if body.get("error") in ("invalid_client", "unauthorized_client"):
            logger.error("Entra refused our client ID or secret. The secret may have expired.")
            raise EntraUnavailable("Microsoft sign-in is temporarily unavailable.")
        raise InvalidEntraToken(f"Code refused: {body.get('error')}")
    return verify_entra_token(body["id_token"], nonce=nonce)


def sign_out_url():
    """Also ends the session at Microsoft, so the next person on a shared computer is not signed in."""
    query = urlencode({"post_logout_redirect_uri": f"{settings.FRONTEND_URL.rstrip('/')}/sign-in"})
    return f"{settings.ENTRA_AUTHORITY}/oauth2/v2.0/logout?{query}"


def verify_entra_token(token, nonce=None):
    """Check signature, issuer, audience, expiry and nonce, and return the user's identity."""
    if not (settings.ENTRA_TENANT_ID and settings.ENTRA_CLIENT_ID):
        raise EntraUnavailable("Microsoft sign-in is not configured.")
    try:
        key = _jwks_client(settings.ENTRA_JWKS_URL).get_signing_key_from_jwt(token).key
        claims = jwt.decode(
            token,
            key,
            algorithms=["RS256"],
            audience=settings.ENTRA_CLIENT_ID,
            issuer=settings.ENTRA_ISSUER,
            options={"require": ["exp", "iss", "aud", "sub"]},
        )
    except jwt.PyJWKClientConnectionError as exc:
        raise EntraUnavailable("Microsoft sign-in is temporarily unavailable.") from exc
    except jwt.PyJWTError as exc:
        raise InvalidEntraToken(str(exc)) from exc

    if nonce is not None and not secrets.compare_digest(str(claims.get("nonce", "")).encode(), nonce.encode()):
        raise InvalidEntraToken("Token was issued for another sign-in.")

    email = (claims.get("email") or claims.get("preferred_username") or "").strip().lower()
    if "@" not in email:
        raise InvalidEntraToken("Token has no email address.")
    return {
        "object_id": claims.get("oid") or claims["sub"],
        "email": email,
        "first_name": claims.get("given_name", "")[:150],
        "last_name": claims.get("family_name", "")[:150],
    }
