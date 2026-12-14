"""Validation of Microsoft Entra External ID tokens."""
from functools import lru_cache

import jwt
from django.conf import settings


class EntraUnavailable(Exception):
    """Entra is not configured, or its signing keys cannot be reached."""


class InvalidEntraToken(Exception):
    pass


@lru_cache(maxsize=1)
def _jwks_client(url):
    return jwt.PyJWKClient(url, timeout=10)


def verify_entra_token(token):
    """Check signature, issuer, audience and expiry, and return the user's identity."""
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

    email = (claims.get("email") or claims.get("preferred_username") or "").strip().lower()
    if "@" not in email:
        raise InvalidEntraToken("Token has no email address.")
    return {
        "object_id": claims.get("oid") or claims["sub"],
        "email": email,
        "first_name": claims.get("given_name", "")[:150],
        "last_name": claims.get("family_name", "")[:150],
    }
