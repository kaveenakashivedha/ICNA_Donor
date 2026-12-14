import time
import uuid

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from django.core.management import CommandError, call_command
from django.db import IntegrityError, transaction
from rest_framework.test import APIClient

from core import entra
from core.models import AuditEvent, DRPRole, PortalUser, UserRole

pytestmark = pytest.mark.django_db(databases=["default", "donation", "payment"])

SIGNING_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
TENANT, CLIENT = "tenant-1", "client-1"
ISSUER = f"https://{TENANT}.ciamlogin.com/{TENANT}/v2.0"


@pytest.fixture
def api():
    return APIClient()


@pytest.fixture(autouse=True)
def dev_settings(settings):
    settings.DEBUG = True  # The test runner turns DEBUG off
    settings.DEV_LOGIN_ENABLED = True


@pytest.fixture
def entra_configured(settings, monkeypatch):
    settings.ENTRA_TENANT_ID, settings.ENTRA_CLIENT_ID, settings.ENTRA_ISSUER = TENANT, CLIENT, ISSUER

    class FakeJwks:
        def get_signing_key_from_jwt(self, token):
            jwt.get_unverified_header(token)
            return type("Key", (), {"key": SIGNING_KEY.public_key()})

    monkeypatch.setattr(entra, "_jwks_client", lambda url: FakeJwks())


def entra_token(key=SIGNING_KEY, **overrides):
    claims = {
        "iss": ISSUER, "aud": CLIENT, "exp": int(time.time()) + 300, "sub": "sub-1", "oid": "oid-1",
        "email": "New.Donor@Example.com", "given_name": "New", "family_name": "Donor",
    }
    return jwt.encode({**claims, **overrides}, key, algorithm="RS256")


def make_user(email, *roles, **kwargs):
    user = PortalUser.objects.create_user(email, **kwargs)
    for role in roles:
        UserRole.objects.create(user=user, role=role)
    return user


def sign_in(api, email):
    response = api.post("/api/v1/auth/dev-login/", {"email": email}, format="json")
    assert response.status_code == 200
    api.credentials(HTTP_AUTHORIZATION=f"Bearer {response.data['access']}")
    return response.data


# --- Development login ---


def test_dev_login_signs_in_with_the_right_role(api):
    data = sign_in(api, "finance@drp.test")
    assert data["user"]["roles"] == ["finance"]
    assert api.get("/api/v1/donor/profile/").data["email"] == "finance@drp.test"


def test_dev_login_only_accepts_listed_accounts(api):
    make_user("real@icna.example", DRPRole.PORTAL_ADMIN)
    response = api.post("/api/v1/auth/dev-login/", {"email": "real@icna.example"}, format="json")
    assert response.status_code == 400


@pytest.mark.parametrize("debug, enabled", [(False, True), (True, False)])
def test_dev_login_is_hidden_outside_development(api, settings, debug, enabled):
    settings.DEBUG, settings.DEV_LOGIN_ENABLED = debug, enabled
    assert api.get("/api/v1/auth/dev-login/").status_code == 404
    assert api.post("/api/v1/auth/dev-login/", {"email": "admin@drp.test"}, format="json").status_code == 404


# --- Entra ---


def test_entra_creates_a_donor_once(api, entra_configured):
    for _ in range(2):
        response = api.post("/api/v1/auth/token-exchange/", {"entra_token": entra_token()}, format="json")
        assert response.status_code == 200
    user = PortalUser.objects.get()
    assert (user.email, user.entra_object_id, user.get_roles()) == ("new.donor@example.com", "oid-1", ["donor"])
    assert not user.has_usable_password()


@pytest.mark.parametrize("overrides", [
    {"key": OTHER_KEY},
    {"aud": "another-app"},
    {"iss": "https://evil.example/v2.0"},
    {"exp": int(time.time()) - 60},
    {"email": ""},
])
def test_entra_rejects_bad_tokens(api, entra_configured, overrides):
    token = entra_token(**overrides)
    response = api.post("/api/v1/auth/token-exchange/", {"entra_token": token}, format="json")
    assert response.status_code in (401, 403)
    assert PortalUser.objects.count() == 0


def test_entra_never_takes_over_an_account_by_email(api, entra_configured):
    make_user("new.donor@example.com", DRPRole.PORTAL_ADMIN, entra_object_id="someone-else")
    response = api.post("/api/v1/auth/token-exchange/", {"entra_token": entra_token()}, format="json")
    assert response.status_code == 409


def test_entra_reports_when_not_configured(api, settings):
    settings.ENTRA_TENANT_ID = ""
    response = api.post("/api/v1/auth/token-exchange/", {"entra_token": "x"}, format="json")
    assert response.status_code == 503


# --- Sessions ---


def test_sign_out_ends_the_session(api):
    refresh = sign_in(api, "donor@drp.test")["refresh"]
    api.credentials()
    assert api.post("/api/v1/auth/refresh/", {"refresh": refresh}, format="json").status_code == 200
    assert api.post("/api/v1/auth/sign-out/", {"refresh": refresh}, format="json").status_code == 204
    assert api.post("/api/v1/auth/refresh/", {"refresh": refresh}, format="json").status_code == 401
    assert api.post("/api/v1/auth/sign-out/", {}, format="json").status_code == 204


def test_deactivated_user_loses_access_immediately(api):
    sign_in(api, "donor@drp.test")
    PortalUser.objects.update(is_active=False)
    assert api.get("/api/v1/donor/profile/").status_code == 401
    api.credentials()
    assert api.post("/api/v1/auth/dev-login/", {"email": "donor@drp.test"}, format="json").status_code == 403


# --- Roles ---

ROLE_ACCESS = {
    "/api/v1/dashboard/": "donor@drp.test",
    "/api/v1/payments/subscriptions/": "donor@drp.test",
    "/api/v1/payments/disputes/": "finance@drp.test",
    "/api/v1/volunteer/roster/": "volunteer@drp.test",
    "/api/v1/donor/management/": "admin@drp.test",
}


@pytest.mark.parametrize("email", sorted(set(ROLE_ACCESS.values())))
def test_each_role_reaches_only_its_own_endpoints(api, email):
    sign_in(api, email)
    for path, allowed in ROLE_ACCESS.items():
        assert api.get(path).status_code == (200 if email == allowed else 403), path


def test_endpoints_require_sign_in(api):
    for path in ROLE_ACCESS:
        assert api.get(path).status_code == 401, path


def test_a_role_cannot_be_given_twice():
    user = make_user("a@example.com", DRPRole.DONOR)
    with pytest.raises(IntegrityError), transaction.atomic():
        UserRole.objects.create(user=user, role=DRPRole.DONOR)


# --- User management ---


def test_admin_changes_roles_and_it_is_audited(api):
    sign_in(api, "admin@drp.test")
    user = make_user("staff@example.com", DRPRole.DONOR, first_name="Sam")
    url = f"/api/v1/donor/management/{user.id}/"

    response = api.patch(url, {"roles": ["finance", "volunteer_coordinator"]}, format="json")
    assert response.status_code == 200
    assert response.data["roles"] == ["finance", "volunteer_coordinator"]

    event = AuditEvent.objects.get()
    assert event.user.email == "admin@drp.test"
    assert event.metadata["before"]["roles"] == ["donor"]
    assert event.metadata["after"]["roles"] == ["finance", "volunteer_coordinator"]

    api.patch(url, {"roles": ["finance", "volunteer_coordinator"]}, format="json")
    assert AuditEvent.objects.count() == 1  # No change, nothing to audit


def test_admin_searches_and_deactivates(api):
    sign_in(api, "admin@drp.test")
    user = make_user("sam@example.com", first_name="Sam", last_name="Lee")
    results = api.get("/api/v1/donor/management/", {"search": "lee sam"}).data["results"]
    assert [u["email"] for u in results] == ["sam@example.com"]

    api.patch(f"/api/v1/donor/management/{user.id}/", {"is_active": False}, format="json")
    user.refresh_from_db()
    assert not user.is_active


@pytest.mark.parametrize("change", [{"roles": ["donor"]}, {"is_active": False}])
def test_admin_cannot_lock_themselves_out(api, change):
    me = sign_in(api, "admin@drp.test")["user"]
    assert api.patch(f"/api/v1/donor/management/{me['id']}/", change, format="json").status_code == 400
    assert PortalUser.objects.get(id=me["id"]).has_role(DRPRole.PORTAL_ADMIN)


def test_update_rejects_bad_input(api):
    sign_in(api, "admin@drp.test")
    user = make_user("a@example.com")
    url = f"/api/v1/donor/management/{user.id}/"
    assert api.patch(url, {"roles": ["superuser"]}, format="json").status_code == 400
    assert api.patch(f"/api/v1/donor/management/{uuid.uuid4()}/", {}, format="json").status_code == 404


def test_grant_role_command():
    user = make_user("first@example.com", DRPRole.DONOR)
    call_command("grant_role", "First@example.com", "portal_admin")
    assert user.has_role(DRPRole.PORTAL_ADMIN)
    with pytest.raises(CommandError):
        call_command("grant_role", "missing@example.com", "portal_admin")
