import uuid
from datetime import datetime, timedelta, timezone as tz
from decimal import Decimal

import pytest
import requests
from django.core.files.base import ContentFile
from django.core.files.storage import InMemoryStorage
from django.utils import timezone
from rest_framework.test import APIClient

from communication import services as email
from communication.models import DeliveryAttempt, MessageQueue, MessageTemplate
from communication.providers import SendRefused, SendThrottled, SendUncertain
from communication.rendering import fill, to_html
from core.models import AuditEvent, DRPRole, NotificationPreference, PortalUser, UserRole
from donation import receipts
from donation.models import (
    Donation, DonationOutboxEvent, OfflineGiving, ReceiptBatch, ReceiptIssuer, TaxReceipt, TaxStatus,
)
from donation.services import record_payment_change
from drp import sharepoint
from tasks.donation_tasks import deliver_donation_events, finish_receipts

pytestmark = pytest.mark.django_db(databases=["default", "donation"])
API, MAIL = "/api/v1/receipts", "/api/v1/communications"


@pytest.fixture(autouse=True)
def files(monkeypatch):
    storage = InMemoryStorage()
    monkeypatch.setattr(TaxReceipt._meta.get_field("pdf_file"), "storage", storage)
    monkeypatch.setattr(OfflineGiving._meta.get_field("proof_file"), "storage", storage)
    return storage


@pytest.fixture(autouse=True)
def quick_pdf(request, monkeypatch):
    if "real_pdf" not in request.keywords:
        monkeypatch.setattr(receipts, "render_pdf", lambda receipt: b"%PDF-" + receipt.receipt_number.encode())


@pytest.fixture(autouse=True)
def config(settings):
    settings.RECEIPTS_LIVE = True
    settings.ACS_CONNECTION_STRING = settings.ACS_SENDER_ADDRESS = ""


def person(address, *roles, **fields):
    user = PortalUser.objects.create_user(address, **fields)
    for role in roles:
        UserRole.objects.create(user=user, role=role)
    client = APIClient()
    client.force_authenticate(user)
    client.user = user
    return client


HOME = {"street": "12 Elm St", "city": "Toronto", "province": "ON", "postal_code": "M5V 1A1"}


@pytest.fixture
def donor():
    return person("donor@example.com", DRPRole.DONOR, first_name="Amina", last_name="Yusuf", **HOME)


@pytest.fixture
def finance():
    return person("finance@example.com", DRPRole.FINANCE)


@pytest.fixture
def admin():
    return person("admin@example.com", DRPRole.PORTAL_ADMIN)


def issuer_data(**changes):
    return {
        "legal_name": "Test Charity", "registration_number": "123456789RR0001", "address": "1 Test St\nToronto, ON",
        "place_of_issue": "Toronto, ON", "signatory_name": "A. Signer", "receipt_prefix": "TC", **changes,
    }


@pytest.fixture
def issuer():
    return ReceiptIssuer.objects.create(**issuer_data())


def gift(donor, amount="100.00", when=datetime(2026, 5, 1, 12, tzinfo=tz.utc), **changes):
    return Donation.objects.create(**{
        "donor_id": donor.user.id, "donor_name": donor.user.full_name, "donor_email": donor.user.email,
        "amount": Decimal(amount), "donated_at": when, "status": "confirmed", "tax_status": TaxStatus.ELIGIBLE, **changes,
    })


def issue(finance, donation, cents=10000, status=201, **details):
    response = finance.post(f"{API}/gifts/{donation.id}/", {"amount_cents": cents, **details})
    assert response.status_code == status, response.data
    return response.data


def refund(donation, cents):
    donation.payment_intent_id = donation.payment_intent_id or uuid.uuid4()
    donation.save()
    record_payment_change({"payment_id": donation.payment_intent_id, "refunded_cents": cents, "disputed": False})


def error(response):
    return str(response.data["error"]["detail"])


def emails():
    deliver_donation_events()
    return list(MessageQueue.objects.order_by("created_at"))


# --- Issuing ---


def test_issued_receipt_reaches_the_donor(donor, finance, issuer):
    result = issue(finance, gift(donor))
    assert (result["status"], result["number"], result["amount_cents"]) == ("issued", "TC-2026-000001", 10000)
    assert result["donor_address"] == "12 Elm St\nToronto, ON  M5V 1A1"
    assert AuditEvent.objects.get().action == "receipt.issued"

    mine = donor.get(f"{API}/").data["results"]
    assert [r["number"] for r in mine] == ["TC-2026-000001"] and "donor_address" not in mine[0]
    file = donor.get(f"{API}/{result['id']}/file/")
    assert b"".join(file.streaming_content) == b"%PDF-TC-2026-000001"

    [message] = emails()
    assert (message.template_key, message.recipient_email) == ("receipt_ready", "donor@example.com")
    assert "TC-2026-000001" in message.body and "/portal/receipts" in message.body


def test_only_the_donor_and_finance_can_open_a_receipt(donor, finance, admin, issuer):
    other = person("other@example.com", DRPRole.DONOR)
    receipt = issue(finance, gift(donor))
    for client in (other, admin):
        assert client.get(f"{API}/{receipt['id']}/file/").status_code == 404
    assert finance.get(f"{API}/{receipt['id']}/file/").status_code == 200
    for client in (donor, admin):
        for path in ("waiting/", "ledger/", "batches/", "issuers/", f"ledger/{receipt['id']}/"):
            assert client.get(f"{API}/{path}").status_code == 403
        assert client.post(f"{API}/ledger/{receipt['id']}/void/", {"reason": "x"}).status_code == 403


def test_a_gift_gets_only_one_receipt(donor, finance, issuer):
    donation = gift(donor)
    issue(finance, donation)
    issue(finance, donation, status=409)
    assert TaxReceipt.objects.count() == 1


@pytest.mark.parametrize("changes", [
    {"status": "refunded", "tax_status": "not_eligible"}, {"status": "disputed", "tax_status": "pending"},
    {"tax_status": "pending"}, {"status": "pending"},
])
def test_ineligible_gifts_get_no_receipt(donor, finance, issuer, changes):
    issue(finance, gift(donor, **changes), status=409)


def test_receipt_covers_only_what_was_not_refunded(donor, finance, issuer):
    donation = gift(donor)
    refund(donation, 2500)
    issue(finance, donation, cents=10000, status=409)  # Finance saw the amount before the refund
    assert issue(finance, donation, cents=7500)["amount_cents"] == 7500


def test_tax_year_follows_local_time(donor, finance, issuer):
    late = gift(donor, when=datetime(2026, 1, 1, 3, tzinfo=tz.utc))  # 10 pm on December 31 in Toronto
    assert issue(finance, late)["number"] == "TC-2025-000001"


def test_missing_address_blocks_until_finance_fills_it_in(finance, issuer):
    donor = person("new@example.com", DRPRole.DONOR, first_name="New")
    donation = gift(donor)
    [row] = finance.get(f"{API}/waiting/?year=2026").data["results"]
    assert "address is missing" in row["problem"]
    issue(finance, donation, status=409)
    assert issue(finance, donation, address="5 Oak Ave\nOttawa")["donor_address"] == "5 Oak Ave\nOttawa"
    assert finance.get(f"{API}/waiting/?year=2026").data["results"] == []


def test_gift_in_kind_needs_a_description(donor, finance, issuer):
    donation = gift(donor, channel="offline")
    OfflineGiving.objects.create(
        donation=donation, donor_id=donor.user.id, entered_by_id=donor.user.id, amount=donation.amount,
        method="in_kind", received_date="2026-05-01",
    )
    issue(finance, donation, status=409)
    issue(finance, donation, description="Ten winter coats")


def test_nobody_issues_or_cancels_receipts_for_their_own_giving(finance, issuer):
    for field, value in HOME.items():
        setattr(finance.user, field, value)
    finance.user.save()
    donation = gift(finance, donor_name="F")
    issue(finance, donation, status=409)
    colleague = person("second@example.com", DRPRole.FINANCE)
    receipt = issue(colleague, donation)
    assert finance.post(f"{API}/ledger/{receipt['id']}/void/", {"reason": "x"}).status_code == 409


def test_samples_never_use_official_numbers(donor, finance, issuer, settings):
    settings.RECEIPTS_LIVE = False
    donation = gift(donor)
    sample = issue(finance, donation)
    assert (sample["number"], sample["is_sample"]) == ("SAMPLE-TC-2026-000001", True)
    settings.RECEIPTS_LIVE = True
    response = finance.post(f"{API}/ledger/{sample['id']}/replace/", {"reason": "Now official", "amount_cents": 10000})
    assert (response.data["number"], response.data["is_sample"]) == ("TC-2026-000001", False)
    # An official receipt does not refer to a sample
    assert TaxReceipt.objects.get(receipt_number="TC-2026-000001").replaces is None


@pytest.mark.real_pdf
def test_pdf_shows_what_the_tax_agency_requires(donor, finance, issuer, files, settings):
    from django.template.loader import render_to_string

    settings.RECEIPTS_LIVE = False
    donor.user.first_name = "<b>Amina</b>"
    donor.user.save()
    receipt = TaxReceipt.objects.get(id=issue(finance, gift(donor, "1234.50"), cents=123450)["id"])
    assert files.open(receipt.pdf_file.name).read().startswith(b"%PDF-")
    html = render_to_string("donation/receipt.html", {"receipt": receipt, "issuer": issuer, "donation": receipt.donation})
    for text in ("Official receipt for income tax purposes", "123456789RR0001", "SAMPLE-TC-2026-000001", "12 Elm St",
                 "$1,234.50 CAD", "Toronto, ON", "A. Signer", "canada.ca/charities-giving", "Not valid"):
        assert text in html
    assert "<b>Amina</b>" not in html


# --- When storing fails ---


def test_failed_pdf_is_finished_later_with_the_same_number(donor, finance, issuer, monkeypatch):
    working = receipts.render_pdf
    monkeypatch.setattr(receipts, "render_pdf", lambda receipt: 1 / 0)
    receipt = issue(finance, gift(donor))
    assert receipt["status"] == "pending"
    assert donor.get(f"{API}/").data["results"] == [] and emails() == []

    monkeypatch.setattr(receipts, "render_pdf", working)
    TaxReceipt.objects.update(created_at=timezone.now() - timedelta(minutes=5))
    finish_receipts()
    finish_receipts()
    done = TaxReceipt.objects.get()
    assert (done.status, done.receipt_number) == ("issued", receipt["number"])
    assert len(emails()) == 1


# --- Cancelling and replacing ---


def test_cancelled_receipt_stays_on_record_and_tells_the_donor(donor, finance, issuer):
    donation = gift(donor)
    receipt = issue(finance, donation)
    url = f"{API}/ledger/{receipt['id']}/void/"
    assert finance.post(url, {}).status_code == 400
    assert finance.post(url, {"reason": "Wrong donor"}).data["status"] == "void"
    assert finance.post(url, {"reason": "Again"}).status_code == 409
    assert donor.get(f"{API}/{receipt['id']}/file/").status_code == 404
    assert donor.get(f"{API}/").data["results"][0]["status"] == "void"
    assert finance.get(f"{API}/{receipt['id']}/file/").status_code == 200
    # The first email was not written yet when the receipt was cancelled, so only the cancellation goes out
    [message] = emails()
    assert message.template_key == "receipt_cancelled" and "Wrong donor" in message.body

    again = issue(finance, donation)
    assert again["number"] == "TC-2026-000002"
    assert finance.get(f"{API}/ledger/{again['id']}/").data["replaces"]["number"] == "TC-2026-000001"


def test_refund_flags_the_receipt_and_finance_replaces_it(donor, finance, issuer):
    donation = gift(donor)
    receipt = issue(finance, donation)
    assert finance.get(f"{API}/ledger/").data["correct_count"] == 0
    refund(donation, 4000)
    flagged = finance.get(f"{API}/ledger/?status=correct").data
    assert (flagged["correct_count"], flagged["results"][0]["eligible_cents"]) == (1, 6000)
    emails()

    body = {"reason": "Partly refunded", "amount_cents": 6000}
    new = finance.post(f"{API}/ledger/{receipt['id']}/replace/", body).data
    assert (new["amount_cents"], new["number"]) == (6000, "TC-2026-000002")
    assert finance.get(f"{API}/ledger/").data["correct_count"] == 0
    written = emails()
    assert [m.template_key for m in written] == ["receipt_ready", "refund_made", "receipt_ready"]
    assert "$40.00 of your $100.00" in written[1].body
    assert "replaces receipt TC-2026-000001" in written[2].body


def test_receipt_stays_valid_when_its_replacement_is_not_allowed(donor, finance, issuer):
    donation = gift(donor)
    receipt = issue(finance, donation)
    refund(donation, 10000)
    response = finance.post(f"{API}/ledger/{receipt['id']}/replace/", {"reason": "x", "amount_cents": 0})
    assert response.status_code == 409
    assert TaxReceipt.objects.get().status == "issued"
    assert AuditEvent.objects.filter(action="receipt.replaced").count() == 0


# --- A whole year ---


def start_batch(finance, year=2026, status=202):
    response = finance.post(f"{API}/batches/", {"year": year})
    assert response.status_code == status, response.data
    return status == 202 and ReceiptBatch.objects.get(id=response.data["id"])


def test_yearly_run_issues_what_it_can_and_sends_one_email_each(donor, finance, issuer):
    no_address = person("new@example.com", DRPRole.DONOR, first_name="New")
    gift(donor), gift(donor, "50.25"), gift(no_address)
    gift(donor, when=datetime(2025, 5, 1, tzinfo=tz.utc))
    batch = start_batch(finance)
    start_batch(finance, status=409)  # One at a time
    receipts.run_batch(batch)
    batch.refresh_from_db()
    assert (batch.status, batch.total_receipts, batch.generated_count, batch.failed_count) == ("completed", 3, 2, 1)
    [message] = emails()
    assert message.template_key == "receipts_ready" and "$150.25 in total" in message.body and ": 2," in message.body

    second = start_batch(finance)  # Nothing new: no more receipts or emails
    receipts.run_batch(second)
    assert TaxReceipt.objects.count() == 2 and len(emails()) == 1


def test_interrupted_yearly_run_continues(donor, finance, issuer):
    gift(donor), gift(donor)
    batch = start_batch(finance)
    receipts.try_finish(receipts.prepare(Donation.objects.first().id, finance.user.id, batch=batch))
    finish_receipts()
    assert TaxReceipt.objects.count() == 1  # Still moving, as far as anyone can tell
    ReceiptBatch.objects.update(updated_at=timezone.now() - timedelta(hours=1))
    finish_receipts()
    batch.refresh_from_db()
    assert (batch.status, batch.generated_count) == ("completed", 2)
    assert [m.template_key for m in emails()] == ["receipts_ready"]


def test_yearly_run_needs_an_issuer_and_a_past_year(finance):
    start_batch(finance, status=409)
    start_batch(finance, year=timezone.localdate().year + 1, status=400)


# --- Issuers ---


def test_each_issuer_receipts_its_own_gifts(donor, finance):
    def add(status=201, **changes):
        response = finance.post(f"{API}/issuers/", issuer_data(**changes), format="json")
        assert response.status_code == status, response.data
        return response

    relief = add(covers=["ICNA Relief"], receipt_prefix="REL").data
    issue(finance, gift(donor, donate_to="ICCM"), status=409)
    add(registration_number="987654321RR0001", legal_name="Main")
    add(400, registration_number="987654321RR0002", covers=["ICNA Relief"])
    add(400, registration_number="987654321RR0003")  # Two issuers for "everything else"
    add(400, registration_number="123")
    add(400, registration_number="987654321RR0004", receipt_prefix="a b")
    assert issue(finance, gift(donor, donate_to="ICNA Relief"))["number"].startswith("REL-")
    assert issue(finance, gift(donor, donate_to="ICCM"))["issuer"] == "Main"

    response = finance.put(f"{API}/issuers/{relief['id']}/", issuer_data(covers=["ICNA Relief"], address="New"), format="json")
    assert response.status_code == 200 and response.data["address"] == "New"


# --- Emails about giving ---


def offline(donor, **changes):
    response = donor.post("/api/v1/donations/offline/gifts/", {
        "amount_cents": 5000, "method": "cash", "received_date": "2026-05-01", "notes": "n", **changes,
    })
    assert response.status_code == 201
    return response.data


def test_offline_gift_emails(donor, finance):
    record = offline(donor)
    assert {(m.template_key, m.recipient_email) for m in emails()} == {
        ("offline_received", "donor@example.com"), ("finance_review", "finance@example.com"),
    }
    review = f"/api/v1/donations/review/gifts/{record['id']}"
    finance.post(f"{review}/return/", {"note": "Add a photo"})
    assert emails()[-1].template_key == "offline_returned" and "Add a photo" in emails()[-1].body
    changed = donor.put(f"/api/v1/donations/offline/gifts/{record['id']}/", {
        "amount_cents": 5000, "method": "cash", "received_date": "2026-05-01",
    }).data
    finance.post(f"{review}/approve/", {"version": changed["version"]})
    assert emails()[-1].template_key == "offline_approved"
    emails()
    keys = [m.template_key for m in emails()]
    assert (keys.count("offline_approved"), keys.count("offline_returned")) == (1, 1)


def test_donor_is_not_told_what_they_cancelled_themselves(donor, finance):
    record = offline(donor)
    emails()
    donor.post(f"/api/v1/donations/offline/gifts/{record['id']}/cancel/")
    assert "offline_cancelled" not in [m.template_key for m in emails()]


def test_repeated_event_writes_one_email(donor):
    from django.db import transaction

    with transaction.atomic(using="donation"):
        DonationOutboxEvent.record("DonationConfirmed", {"donation_id": gift(donor).id})
    emails()
    DonationOutboxEvent.objects.update(status="pending")
    assert len(emails()) == 1


def test_donor_can_turn_an_email_off(donor, finance, issuer):
    url = "/api/v1/donor/notification-preferences/"
    assert donor.get(url).data["receipt_issued"] is True
    assert donor.patch(url, {"receipt_issued": False}).data["receipt_issued"] is False
    issue(finance, gift(donor))
    assert emails()[0].status == "skipped"
    assert NotificationPreference.objects.count() == 1


# --- Sending ---


class FakeEmail:
    def __init__(self):
        self.sent, self.error = [], None

    def send(self, **message):
        if self.error:
            raise self.error
        self.sent.append(message)


@pytest.fixture
def provider(monkeypatch, settings):
    settings.ACS_CONNECTION_STRING = settings.ACS_SENDER_ADDRESS = "set"
    fake = FakeEmail()
    monkeypatch.setattr(email, "get_provider", lambda: fake)
    return fake


def queued(**fields):
    return MessageQueue.objects.create(**{
        "template_key": "receipt_ready", "recipient_email": "donor@example.com", "subject": "S", "body": "B",
        "dedupe_key": uuid.uuid4().hex, **fields,
    })


def test_email_is_sent_once(provider):
    message = queued()
    email.send_waiting()
    email.send_waiting()
    message.refresh_from_db()
    assert (message.status, len(provider.sent), message.attempts.count()) == ("sent", 1, 1)


def test_unclear_failure_is_retried_later_with_the_same_operation(provider):
    message, provider.error = queued(), SendUncertain("timeout")
    email.send_waiting()
    email.send_waiting()  # Too early to try again
    operation = message.operation_id
    message.refresh_from_db()
    assert (message.status, message.attempt_count, message.operation_id) == ("pending", 1, operation)
    for _ in range(4):
        MessageQueue.objects.update(available_at=timezone.now())
        email.send_waiting()
    message.refresh_from_db()
    assert (message.status, message.attempt_count, message.last_error) == ("failed", 5, "timeout")


def test_throttling_stops_the_run_and_does_not_count(provider):
    queued(), queued()
    provider.error = SendThrottled(90)
    email.send_waiting()
    assert DeliveryAttempt.objects.count() == 1
    assert set(MessageQueue.objects.values_list("status", "attempt_count")) == {("pending", 0)}


def test_admin_retries_a_refused_email(provider, admin, donor, finance):
    message, provider.error = queued(), SendRefused("Bad address")
    operation = message.operation_id
    email.send_waiting()
    listed = admin.get(f"{MAIL}/messages/?status=failed").data
    assert (listed["failed_count"], listed["results"][0]["last_error"]) == (1, "Bad address")
    for client in (donor, finance):
        assert client.get(f"{MAIL}/messages/").status_code == 403
        assert client.post(f"{MAIL}/messages/{message.id}/retry/").status_code == 403

    provider.error = None
    assert admin.post(f"{MAIL}/messages/{message.id}/retry/").status_code == 200
    email.send_waiting()
    assert admin.post(f"{MAIL}/messages/{message.id}/retry/").status_code == 409
    message.refresh_from_db()
    assert message.status == "sent" and message.operation_id != operation
    assert AuditEvent.objects.get().action == "message.retried"


def test_without_a_connection_emails_are_saved_and_never_claimed_as_sent(admin):
    message = queued()
    email.send_waiting()
    message.refresh_from_db()
    assert (message.status, message.sent_at) == ("not_sent", None)
    assert admin.post(f"{MAIL}/messages/{message.id}/retry/").status_code == 409


# --- Templates ---


def test_admin_changes_the_wording(admin, finance, donor, issuer):
    url = f"{MAIL}/templates/receipt_ready/"
    wording = {"subject": "Receipt {{ number }}", "body": "Salam {{ name }}"}
    assert finance.put(url, wording).status_code == 403
    bad = admin.put(url, {**wording, "body": "{{ password }}"})
    assert bad.status_code == 400 and "password" in error(bad)
    assert admin.put(url, wording).data["changed"] is True
    issue(finance, gift(donor))
    assert (emails()[0].subject, emails()[0].body) == ("Receipt TC-2026-000001", "Salam Amina Yusuf")
    admin.delete(url)
    assert not MessageTemplate.objects.exists()
    assert admin.put(f"{MAIL}/templates/nope/", wording).status_code == 404


def test_every_standard_template_previews_cleanly(admin):
    for template in admin.get(f"{MAIL}/templates/").data["results"]:
        preview = admin.post(f"{MAIL}/templates/{template['key']}/preview/", {k: template[k] for k in ("subject", "body")})
        assert preview.status_code == 200 and "{{" not in preview.data["subject"] + preview.data["html"]


def test_values_cannot_add_html_or_variables():
    assert fill("Hi {{ name }}", {"name": "{{ link }}"}) == "Hi {{ link }}"
    assert "<script>" not in to_html("<script>alert(1)</script>")


def test_donor_sees_only_their_own_messages(donor):
    queued(recipient_id=donor.user.id, subject="Mine")
    queued(recipient_id=uuid.uuid4(), subject="Other")
    assert [m["subject"] for m in donor.get(f"{MAIL}/mine/").data["results"]] == ["Mine"]


# --- Profile ---


def test_donor_updates_the_name_and_address_on_receipts(donor):
    url = "/api/v1/donor/profile/"
    assert donor.patch(url, {"city": "Ottawa", "email": "x@x.com", "is_staff": True}).data["city"] == "Ottawa"
    assert donor.patch(url, {"street": ""}, format="json").status_code == 400
    donor.user.refresh_from_db()
    assert donor.user.email == "donor@example.com" and not donor.user.is_staff
    assert donor.user.mailing_address == "12 Elm St\nOttawa, ON  M5V 1A1"


# --- SharePoint ---


def test_sharepoint_storage(monkeypatch, settings):
    settings.SHAREPOINT_SITE_URL = "https://icna.sharepoint.com/sites/drp"
    stored, calls = {}, []

    def answer(status, body=None, content=b""):
        response = requests.Response()
        response.status_code = status
        response._content = content if body is None else __import__("json").dumps(body).encode()
        return response

    def fake(method, url, data=None, **kwargs):
        calls.append((method, url))
        if url.endswith("/sites/icna.sharepoint.com:/sites/drp"):
            return answer(200, {"id": "site"})
        if url.endswith("/sites/site/drives"):
            return answer(200, {"value": [{"name": "Documents", "id": "d0"}, {"name": "Tax Receipts", "id": "d1"}]})
        path = url.split("/drives/d1/root:/")[1]
        name = path.removesuffix(":/content")
        if method == "PUT":
            stored[name] = data
            return answer(201, {})
        if name not in stored:
            return answer(404, {})
        if method == "DELETE":
            del stored[name]
            return answer(204)
        return answer(200, None, stored[name]) if path != name else answer(200, {"webUrl": f"https://sp/{name}", "size": 3})

    monkeypatch.setattr(sharepoint.requests, "request", fake)
    monkeypatch.setattr(sharepoint.token, "get", lambda: "t")
    storage = sharepoint.SharePointStorage("Tax Receipts")
    name = storage.save("tax-receipts/2026/R 1.pdf", ContentFile(b"abc"))
    assert list(stored) == ["tax-receipts/2026/" + name.rsplit("/")[-1].replace(" ", "%20")]
    assert storage.open(name).read() == b"abc" and storage.size(name) == 3
    assert storage.web_url(name).startswith("https://sp/")
    assert storage.save(name, ContentFile(b"new")) != name  # Never overwrites
    storage.delete(name)
    assert not storage.exists(name)
    with pytest.raises(FileNotFoundError):
        storage.open(name)
    with pytest.raises(sharepoint.SharePointError):
        sharepoint.SharePointStorage("Missing").exists("x")
