"""Checks for settings and limits that only matter once the portal is live."""

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient
from rest_framework.throttling import SimpleRateThrottle

from core.models import DRPRole, PortalUser, UserRole

pytestmark = pytest.mark.django_db(databases=["default", "donation", "payment"])


@pytest.fixture
def tight_limit(monkeypatch):
    cache.clear()
    monkeypatch.setattr(SimpleRateThrottle, "THROTTLE_RATES", {"user": "3/min"})
    yield
    cache.clear()


def signed_in(email):
    user = PortalUser.objects.create_user(email)
    UserRole.objects.create(user=user, role=DRPRole.DONOR)
    api = APIClient()
    api.force_authenticate(user)
    return api


def test_one_person_is_limited_without_affecting_others(tight_limit):
    busy = signed_in("busy@example.org")
    codes = [busy.get("/api/v1/donor/profile/").status_code for _ in range(4)]
    assert codes[:3] == [200, 200, 200]
    assert codes[3] == 429
    assert signed_in("other@example.org").get("/api/v1/donor/profile/").status_code == 200


def test_requests_without_sign_in_are_not_counted(tight_limit):
    # They all come from the portal's server, so counting them would lock everyone out together
    api = APIClient()
    codes = [api.post("/api/v1/auth/refresh/", {"refresh": "not-a-token"}, format="json").status_code
             for _ in range(5)]
    assert 429 not in codes


def test_admin_pages_can_be_turned_off(settings):
    import importlib
    from django.urls import clear_url_caches

    import drp.urls

    settings.ADMIN_ENABLED = False
    clear_url_caches()
    importlib.reload(drp.urls)
    try:
        assert APIClient().get("/admin/login/").status_code == 404
    finally:
        settings.ADMIN_ENABLED = True
        importlib.reload(drp.urls)
        clear_url_caches()
