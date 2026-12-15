import pytest
from rest_framework.test import APIClient

from core.models import AuditEvent, DRPRole, PortalUser, UserRole
from donation import receipts
from donation.models import DesignationOption, ReceiptIssuer

pytestmark = pytest.mark.django_db(databases=["default", "donation", "payment"])
API = "/api/v1/donations/preferences"


def person(address, role):
    user = PortalUser.objects.create_user(address)
    UserRole.objects.create(user=user, role=role)
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def admin():
    return person("admin@example.com", DRPRole.PORTAL_ADMIN)


@pytest.fixture
def donor():
    return person("donor@example.com", DRPRole.DONOR)


def choices(client, field="project"):
    return client.get("/api/v1/donations/options/").data[field]


def option(name):
    return DesignationOption.objects.get(name=name)


def change(client, current, **data):
    return client.patch(f"{API}/{option(current).id}/", data, format="json")


def issuer(number, *covers, **fields):
    return ReceiptIssuer.objects.create(
        legal_name=f"Charity {number}", registration_number=f"12345678{number}RR0001", address="1 Main St",
        receipt_prefix=f"C{number}", covers=list(covers), **fields,
    )


def test_lists_start_as_they_were(donor):
    assert choices(donor, "donate_to") == ["ICNA Sisters", "ICNA Relief", "ICNA Central", "ICCM", "Alfalah"]
    assert choices(donor, "donation_type") == ["General Donation", "Zakat", "Fitrana", "Membership"]
    assert len(choices(donor)) == 7


@pytest.mark.parametrize("role", [DRPRole.DONOR, DRPRole.FINANCE, DRPRole.VOLUNTEER_COORDINATOR])
def test_only_portal_administrators_can_edit(role):
    client, existing = person("other@example.com", role), option("OSP")
    assert client.get(f"{API}/").status_code == 403
    assert client.post(f"{API}/", {"field": "project", "name": "X"}, format="json").status_code == 403
    assert client.patch(f"{API}/{existing.id}/", {"name": "X"}, format="json").status_code == 403
    assert client.post(f"{API}/{existing.id}/move/", {"direction": "up"}, format="json").status_code == 403


def test_add_rename_hide_and_show(admin, donor):
    added = admin.post(f"{API}/", {"field": "project", "name": "  Ramadan   Meals "}, format="json")
    assert added.status_code == 201 and choices(donor)[-1] == "Ramadan Meals"
    assert change(admin, "Ramadan Meals", name="Ramadan Food").status_code == 200
    assert choices(donor)[-1] == "Ramadan Food"
    change(admin, "OSP", is_active=False)
    assert "OSP" not in choices(donor)
    listed = {o["name"]: o["is_active"] for o in admin.get(f"{API}/").data["results"][2]["options"]}
    assert listed["OSP"] is False
    change(admin, "OSP", is_active=True)
    assert choices(donor)[-1] == "OSP"
    assert AuditEvent.objects.filter(resource_type="donation_preference").count() == 4


def test_names_must_be_filled_in_and_different(admin):
    def add(name, field="project"):
        return admin.post(f"{API}/", {"field": field, "name": name}, format="json")

    assert add("   ").status_code == add("x" * 81).status_code == add("X", "colour").status_code == 400
    assert add("winter relief").status_code == 409
    assert add("Winter Relief", "donation_type").status_code == 201  # Another list is fine
    change(admin, "OSP", is_active=False)
    assert "show it again" in add("osp").data["error"]["detail"]
    assert change(admin, "Others", name="Winter relief").status_code == 409
    assert change(admin, "Others", name="others").status_code == 200  # Only its own capitals


def test_order(admin, donor):
    def move(name, direction):
        return admin.post(f"{API}/{option(name).id}/move/", {"direction": direction}, format="json").status_code

    before = choices(donor)
    assert move("Seniors Support", "up") == 200
    assert choices(donor)[:2] == ["Seniors Support", "Alduha Institute"]
    assert move("Seniors Support", "up") == 200  # Already first
    assert move("Seniors Support", "down") == 200
    assert choices(donor) == before
    change(admin, "Seniors Support", is_active=False)
    assert move("Annual Convention", "up") == 200  # Passes the hidden one
    assert choices(donor)[:2] == ["Annual Convention", "Alduha Institute"]
    assert move("Alduha Institute", "sideways") == 400


def test_hidden_choice_is_refused_for_new_gifts(admin, donor):
    change(admin, "OSP", is_active=False)
    for path, data in [
        ("/api/v1/payments/checkout-session/", {"amount": 500, "project": "OSP"}),
        ("/api/v1/donations/offline/gifts/", {
            "amount_cents": 500, "method": "cash", "received_date": "2026-01-05", "project": "OSP",
        }),
    ]:
        assert donor.post(path, data, format="json").status_code == 400


def test_rename_keeps_the_charity_that_issues_receipts(admin):
    relief, rest = issuer(1, "ICNA Relief"), issuer(2)
    retired = issuer(3, "ICNA Relief", is_active=False)
    assert change(admin, "ICNA Relief", name="Relief Canada").status_code == 200
    active = receipts.active_issuers()
    assert receipts.find_issuer("ICNA Relief", active) == relief  # Gifts already made, and recurring gifts
    assert receipts.find_issuer("Relief Canada", active) == relief
    assert receipts.find_issuer("ICCM", active) == rest
    retired.refresh_from_db()
    assert retired.covers == ["ICNA Relief", "Relief Canada"]
    # The old name still belongs to the first charity, so another choice cannot take it
    refused = change(admin, "ICCM", name="ICNA Relief")
    assert refused.status_code == 409 and "Charity 1" in refused.data["error"]["detail"]
    assert change(admin, "Relief Canada", name="ICNA Relief").status_code == 200


def test_finance_can_still_save_an_issuer_with_old_and_hidden_names(admin):
    relief = issuer(1, "ICNA Relief")
    change(admin, "ICNA Relief", name="Relief Canada")
    change(admin, "Relief Canada", is_active=False)
    finance = person("finance@example.com", DRPRole.FINANCE)
    listed = finance.get("/api/v1/receipts/issuers/").data
    assert "Relief Canada" in listed["choices"]
    data = {**listed["results"][0], "place_of_issue": "Toronto, ON", "signatory_name": "A. Khan"}
    saved = finance.put(f"/api/v1/receipts/issuers/{relief.id}/", data, format="json")
    assert saved.status_code == 200 and saved.data["covers"] == ["ICNA Relief", "Relief Canada"]
    data["covers"] = ["Somewhere else"]
    assert finance.put(f"/api/v1/receipts/issuers/{relief.id}/", data, format="json").status_code == 400
