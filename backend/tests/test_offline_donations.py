from datetime import timedelta

import pytest
from django.core.files.storage import InMemoryStorage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from rest_framework.test import APIClient

from core.models import AuditEvent, DRPRole, PortalUser, UserRole
from donation.models import Donation, DonationOutboxEvent, OfflineGiving, OfflinePledge

pytestmark = pytest.mark.django_db(databases=["default", "donation"])

MINE, REVIEW = "/api/v1/donations/offline", "/api/v1/donations/review"
PDF = b"%PDF-1.7 a cheque"


@pytest.fixture(autouse=True)
def proofs(monkeypatch):
    storage = InMemoryStorage()
    monkeypatch.setattr(OfflineGiving._meta.get_field("proof_file"), "storage", storage)
    return storage


def person(email, *roles, **names):
    user = PortalUser.objects.create_user(email, **names)
    for role in roles:
        UserRole.objects.create(user=user, role=role)
    client = APIClient()
    client.force_authenticate(user)
    client.user = user
    return client


@pytest.fixture
def donor():
    return person("donor@example.com", DRPRole.DONOR, first_name="Amina", last_name="Yusuf")


@pytest.fixture
def finance():
    return person("finance@example.com", DRPRole.FINANCE)


def gift(**changes):
    return {
        "amount_cents": 12550, "received_date": str(timezone.localdate()), "method": "cheque",
        "donate_to": "ICNA Relief", "donation_type": "Zakat", "notes": "Cheque 104", **changes,
    }


def pledge(**changes):
    return {
        "amount_cents": 5000, "frequency": "weekly",
        "next_expected_date": str(timezone.localdate() + timedelta(days=7)), **changes,
    }


def submit(client, kind="gifts", data=None, status=201, url=MINE):
    response = client.post(f"{url}/{kind}/", data or (gift() if kind == "gifts" else pledge()))
    assert response.status_code == status, response.data
    return response.data


def events():
    return list(DonationOutboxEvent.objects.order_by("created_at").values_list("event_type", flat=True))


def detail(response):
    return str(response.data["error"]["detail"])


def test_submitted_gift_waits_for_finance_and_does_not_count(donor):
    record = submit(donor)
    assert (record["review_status"], record["tax_status"], record["submitted_by"]) == ("pending", "pending", "donor")
    assert not Donation.objects.exists()
    assert donor.get("/api/v1/donations/summary/").data["total_cents"] == 0
    assert events() == ["OfflineDonationSubmitted"]


def test_approved_gift_becomes_one_tax_eligible_donation(donor, finance):
    record = submit(donor, data=gift(received_date="2025-12-31"))
    url = f"{REVIEW}/gifts/{record['id']}/approve/"
    response = finance.post(url, {"version": record["version"]})
    assert response.status_code == 200, response.data
    assert (response.data["review_status"], response.data["tax_status"]) == ("approved", "eligible")

    donation = Donation.objects.get()
    assert (donation.channel, donation.status, donation.tax_status) == ("offline", "confirmed", "eligible")
    assert (str(donation.amount), donation.donation_type) == ("125.50", "Zakat")
    # The last day of the year stays in that tax year
    assert donor.get("/api/v1/donations/summary/?year=2025").data["total_cents"] == 12550

    assert finance.post(url, {"version": response.data["version"]}).status_code == 409
    assert Donation.objects.count() == 1
    assert events() == ["OfflineDonationSubmitted", "OfflineDonationApproved"]
    assert AuditEvent.objects.get().action == "offline.approved"


def test_approved_pledge_is_not_a_donation(donor, finance):
    record = submit(donor, "pledges")
    response = finance.post(f"{REVIEW}/pledges/{record['id']}/approve/", {"version": record["version"]})
    assert response.data["review_status"] == "approved"
    assert not Donation.objects.exists()


def test_finance_cannot_approve_an_amount_it_has_not_seen(donor, finance):
    record = submit(donor)
    assert donor.put(f"{MINE}/gifts/{record['id']}/", gift(amount_cents=9_000_000)).status_code == 200
    response = finance.post(f"{REVIEW}/gifts/{record['id']}/approve/", {"version": record["version"]})
    assert response.status_code == 409 and "changed" in detail(response)
    assert not Donation.objects.exists()


def test_nobody_can_approve_their_own_giving(finance):
    UserRole.objects.create(user=finance.user, role=DRPRole.DONOR)
    record = submit(finance)
    response = finance.post(f"{REVIEW}/gifts/{record['id']}/approve/", {"version": record["version"]})
    assert response.status_code == 403
    submit(finance, data=gift(donor_id=str(finance.user.id), approve_now=True), url=REVIEW, status=403)
    assert not Donation.objects.exists() and OfflineGiving.objects.count() == 1
    assert not AuditEvent.objects.exists()


def test_donor_can_edit_and_cancel_only_until_review(donor, finance):
    record = submit(donor)
    url = f"{MINE}/gifts/{record['id']}/"
    assert donor.put(url, gift(amount_cents=20000)).data["amount_cents"] == 20000
    assert donor.post(f"{url}cancel/").data["tax_status"] == "not_eligible"
    assert donor.put(url, gift()).status_code == 409
    assert donor.post(f"{url}cancel/").status_code == 409
    assert finance.put(f"{REVIEW}/gifts/{record['id']}/", gift()).status_code == 409


def test_finance_edit_is_audited(donor, finance):
    record = submit(donor)
    response = finance.put(f"{REVIEW}/gifts/{record['id']}/", gift(amount_cents=12500))
    assert response.data["amount_cents"] == 12500
    audit = AuditEvent.objects.get()
    assert (audit.metadata["before"]["amount_cents"], audit.metadata["after"]["amount_cents"]) == (12550, 12500)


def test_finance_must_give_a_reason_to_cancel(donor, finance):
    record = submit(donor)
    url = f"{REVIEW}/gifts/{record['id']}/cancel/"
    assert finance.post(url, {"note": " "}).status_code == 400
    finance.post(url, {"note": "Cheque was returned"})
    assert donor.get(f"{MINE}/gifts/").data["results"][0]["review_note"] == "Cheque was returned"


@pytest.mark.parametrize("approve_now", [False, True])
def test_finance_records_a_gift_for_a_donor(donor, finance, approve_now):
    found = finance.get("/api/v1/donor/search/?q=amina").data["results"]
    assert [d["email"] for d in found] == ["donor@example.com"]
    record = submit(finance, data=gift(donor_id=found[0]["id"], approve_now=approve_now), url=REVIEW)
    assert record["submitted_by"] == "staff"
    assert record["donor_name"] == "Amina Yusuf"
    assert record["review_status"] == ("approved" if approve_now else "pending")
    assert Donation.objects.filter(donor_id=donor.user.id).count() == approve_now
    assert donor.get(f"{MINE}/gifts/").data["count"] == 1


def test_finance_must_choose_a_real_donor(finance):
    submit(finance, data=gift(donor_id=str(finance.user.id)), url=REVIEW, status=400)


def test_review_queue_lists(donor, finance):
    first, second = submit(donor), submit(donor)
    finance.post(f"{REVIEW}/gifts/{first['id']}/cancel/", {"note": "Duplicate"})
    ids = lambda status: [r["id"] for r in finance.get(f"{REVIEW}/gifts/?status={status}").data["results"]]
    assert ids("pending") == [second["id"]]
    assert ids("reviewed") == [first["id"]]


@pytest.mark.parametrize("role", [DRPRole.DONOR, DRPRole.STAFF, DRPRole.VOLUNTEER_COORDINATOR, DRPRole.PORTAL_ADMIN])
def test_only_finance_can_review(donor, role):
    record = submit(donor)
    other = person("other@example.com", role)
    base = f"{REVIEW}/gifts/{record['id']}/"
    assert other.get(f"{REVIEW}/gifts/").status_code == 403
    assert other.post(f"{REVIEW}/gifts/", gift()).status_code == 403
    assert other.put(base, gift()).status_code == 403
    assert other.post(f"{base}approve/", {"version": record["version"]}).status_code == 403
    assert other.post(f"{base}cancel/", {"note": "x"}).status_code == 403
    # Coordinators also search for people, to add them to a roster
    assert other.get("/api/v1/donor/search/?q=a").status_code == (200 if role == DRPRole.VOLUNTEER_COORDINATOR else 403)


def test_donors_cannot_reach_each_others_records(donor, proofs):
    record = submit(donor, data=gift(proof=SimpleUploadedFile("cheque.pdf", PDF)))
    other = person("other@example.com", DRPRole.DONOR)
    url = f"{MINE}/gifts/{record['id']}/"
    assert other.get(f"{MINE}/gifts/").data["count"] == 0
    assert [other.get(url).status_code, other.put(url, gift()).status_code, other.post(f"{url}cancel/").status_code] == [404] * 3
    assert other.get(f"/api/v1/donations/proof/{record['id']}/").status_code == 404
    assert APIClient().get(f"/api/v1/donations/proof/{record['id']}/").status_code == 401


def test_proof_can_be_opened_by_donor_and_finance(donor, finance, proofs):
    record = submit(donor, data=gift(proof=SimpleUploadedFile("my cheque.pdf", PDF)))
    assert record["proof_file_name"] == "my cheque.pdf"
    for client in (donor, finance):
        response = client.get(f"/api/v1/donations/proof/{record['id']}/")
        assert b"".join(response.streaming_content) == PDF
        assert response["Content-Disposition"] == 'attachment; filename="my cheque.pdf"'


def test_proof_is_kept_on_edit_and_removed_when_replaced(donor, proofs, django_capture_on_commit_callbacks):
    record = submit(donor, data=gift(proof=SimpleUploadedFile("one.pdf", PDF)))
    old = OfflineGiving.objects.get().proof_file.name
    url = f"{MINE}/gifts/{record['id']}/"
    assert donor.put(url, gift()).data["proof_file_name"] == "one.pdf"
    with django_capture_on_commit_callbacks(using="donation", execute=True):
        donor.put(url, gift(proof=SimpleUploadedFile("two.png", b"\x89PNG\r\n\x1a\nimage")))
    new = OfflineGiving.objects.get().proof_file.name
    assert new.endswith(".png") and proofs.exists(new) and not proofs.exists(old)


@pytest.mark.parametrize("name, content, message", [
    ("cheque.pdf", b"<script>alert(1)</script>", "PDF, JPEG or PNG"),
    ("big.pdf", PDF + b"0" * 10 * 1024 * 1024, "10 MB"),
])
def test_bad_proof_is_refused(donor, name, content, message):
    response = donor.post(f"{MINE}/gifts/", gift(proof=SimpleUploadedFile(name, content)))
    assert response.status_code == 400 and message in detail(response)
    assert not OfflineGiving.objects.exists()


@pytest.mark.parametrize("kind, changes", [
    ("gifts", {"amount_cents": 0}),
    ("gifts", {"method": "card"}),
    ("gifts", {"donate_to": "Somewhere else"}),
    ("gifts", {"received_date": str(timezone.localdate() + timedelta(days=2))}),
    ("pledges", {"next_expected_date": "2020-01-01"}),
    ("pledges", {"end_date": str(timezone.localdate())}),
    ("pledges", {"frequency": "daily"}),
])
def test_invalid_records_are_refused(donor, kind, changes):
    submit(donor, kind, gift(**changes) if kind == "gifts" else pledge(**changes), status=400)


def test_overdue_pledge_can_still_be_corrected(donor, finance):
    record = submit(donor, "pledges")
    past = timezone.localdate() - timedelta(days=30)
    OfflinePledge.objects.update(next_expected_date=past)
    response = finance.put(f"{REVIEW}/pledges/{record['id']}/", pledge(amount_cents=700, next_expected_date=str(past)))
    assert response.status_code == 200, response.data


def test_unknown_kind_is_not_found(donor):
    assert donor.get(f"{MINE}/other/").status_code == 404
