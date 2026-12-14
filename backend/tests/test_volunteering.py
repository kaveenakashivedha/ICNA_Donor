import threading
from datetime import datetime, timedelta, timezone as tz

import pytest
from django.db import connection
from django.utils import timezone
from rest_framework.test import APIClient

from communication.models import MessageQueue
from core import volunteering
from core.models import (
    AuditEvent, DRPRole, EventCampaign, OutboxEvent, PortalUser, ShiftSignup, UserRole, VolunteerJob, VolunteerShift,
)
from tasks.core_tasks import deliver_core_events, remind_volunteers

pytestmark = pytest.mark.django_db(databases=["default", "donation", "payment"])
API, MANAGE, EVENTS = "/api/v1/volunteer", "/api/v1/volunteer/manage", "/api/v1/events"


class JsonClient(APIClient):
    default_format = "json"


def person(address, *roles, **fields):
    user = PortalUser.objects.create_user(address, **fields)
    for role in roles:
        UserRole.objects.create(user=user, role=role)
    client = JsonClient()
    client.force_authenticate(user)
    client.user = user
    return client


@pytest.fixture
def donor():
    return person("donor@example.com", DRPRole.DONOR, first_name="Amina")


@pytest.fixture
def other():
    return person("other@example.com", DRPRole.DONOR)


@pytest.fixture
def boss():
    return person("boss@example.com", DRPRole.VOLUNTEER_COORDINATOR)


@pytest.fixture
def job():
    start = timezone.now()
    campaign = EventCampaign.objects.create(
        name="Food drive", location="Oakville", starts_at=start, ends_at=start + timedelta(days=60), is_published=True
    )
    return VolunteerJob.objects.create(campaign=campaign, name="Desk", is_published=True)


def shift(job, days=3.0, hours=3, places=2):
    start = timezone.now() + timedelta(days=days)
    return VolunteerShift.objects.create(job=job, starts_at=start, ends_at=start + timedelta(hours=hours), places=places)


def join(client, shift, status=204):
    response = client.post(f"{API}/shifts/{shift.id}/signup/")
    assert response.status_code == status, response.data
    return status == 409 and str(response.data["error"]["detail"])


def emails():
    deliver_core_events()
    return [m.template_key for m in MessageQueue.objects.order_by("created_at")]


def start_now(shift):
    """Pretend the shift began an hour ago."""
    VolunteerShift.objects.filter(id=shift.id).update(
        starts_at=timezone.now() - timedelta(hours=1), ends_at=timezone.now() + timedelta(hours=2)
    )


# --- Donors ---


def test_donor_joins_leaves_and_joins_again(donor, job):
    s = shift(job)
    assert [o["open"] for o in donor.get(f"{API}/").data["open"]] == [2]
    join(donor, s)
    mine = donor.get(f"{API}/").data
    assert (mine["open"][0]["filled"], mine["coming"][0]["location"], mine["coming"][0]["can_leave"]) == (1, "Oakville", True)
    assert "already signed up" in join(donor, s, 409)
    assert emails() == ["volunteer_joined"]

    assert donor.delete(f"{API}/shifts/{s.id}/signup/").status_code == 204
    assert donor.delete(f"{API}/shifts/{s.id}/signup/").status_code == 409
    assert donor.get(f"{API}/").data["coming"] == []
    emails()
    join(donor, s)
    assert emails() == ["volunteer_joined", "volunteer_left", "volunteer_joined"]
    assert ShiftSignup.objects.count() == 1


def test_confirmation_shows_when_and_where(donor, job):
    s = shift(job)
    VolunteerShift.objects.filter(id=s.id).update(
        starts_at=datetime(2030, 10, 17, 18, tzinfo=tz.utc), ends_at=datetime(2030, 10, 17, 21, 30, tzinfo=tz.utc)
    )
    join(donor, s)
    emails()
    body = MessageQueue.objects.get().body
    assert "Thursday, October 17, 2030, 2:00 p.m. to 5:30 p.m." in body and "Oakville" in body and "Dear Amina" in body


def test_full_shift_refuses_more_people(donor, other, job):
    s = shift(job, places=1)
    join(donor, s)
    assert "full" in join(other, s, 409)


def test_hidden_started_and_cancelled_shifts_cannot_be_joined(donor, job):
    s, started = shift(job), shift(job)
    start_now(started)
    assert "started" in join(donor, started, 409)
    for target in (job, job.campaign):
        target.is_published = False
        target.save()
        assert donor.get(f"{API}/").data["open"] == []
        join(donor, s, 409)
        target.is_published = True
        target.save()
    VolunteerShift.objects.update(cancelled_at=timezone.now())
    assert "cancelled" in join(donor, s, 409)


def test_nobody_joins_two_shifts_at_the_same_time(donor, job):
    first = shift(job, hours=4)
    join(donor, first)
    overlapping = shift(job, days=3.1)
    assert "Desk at that time" in join(donor, overlapping, 409)
    after = shift(job)
    VolunteerShift.objects.filter(id=after.id).update(starts_at=first.ends_at, ends_at=first.ends_at + timedelta(hours=1))
    join(donor, after)


def test_donor_cannot_leave_after_the_start(donor, job):
    s = shift(job)
    join(donor, s)
    start_now(s)
    assert donor.delete(f"{API}/shifts/{s.id}/signup/").status_code == 409


def test_only_coordinators_manage(donor, job):
    s = shift(job)
    admin, finance = person("a@example.com", DRPRole.PORTAL_ADMIN), person("f@example.com", DRPRole.FINANCE)
    for client in (donor, admin, finance):
        for path in ("", "calendar/", "report/?start=2026-01-01&end=2026-02-01", f"jobs/{job.id}/", f"shifts/{s.id}/"):
            assert client.get(f"{MANAGE}/{path}").status_code == 403
        assert client.post(f"{MANAGE}/shifts/{s.id}/roster/", {"volunteer_id": str(donor.user.id)}).status_code == 403
        assert client.get(f"{EVENTS}/manage/").status_code == 403
    assert finance.get(f"{API}/").status_code == 403


# --- Events ---


def event_data(**changes):
    return {"name": "Picnic", "location": "Park", "starts_at": "2030-10-30T10:00", "ends_at": "2030-11-01T12:00",
            "is_published": True, **changes}


def test_event_shows_in_every_month_it_touches(boss, donor):
    event = boss.post(f"{EVENTS}/manage/", event_data()).data
    assert event["starts_at"] == "2030-10-30T10:00:00-04:00"  # Times are Toronto times
    for month, count in (("2030-09", 0), ("2030-10", 1), ("2030-11", 1), ("2030-12", 0)):
        assert len(donor.get(f"{EVENTS}/?month={month}").data["results"]) == count
    assert donor.get(f"{EVENTS}/?month=2030-13").status_code == 400
    boss.put(f"{EVENTS}/manage/{event['id']}/", event_data(is_published=False))
    assert donor.get(f"{EVENTS}/?month=2030-10").data["results"] == []
    assert boss.post(f"{EVENTS}/manage/", event_data(ends_at="2030-10-30T09:00")).status_code == 400


def test_event_or_job_in_use_cannot_be_deleted(boss, job):
    event, s = f"{EVENTS}/manage/{job.campaign_id}/", shift(job)
    assert boss.delete(event).status_code == 409 and boss.delete(f"{MANAGE}/jobs/{job.id}/").status_code == 409
    assert not AuditEvent.objects.exists()
    s.delete()
    assert boss.delete(f"{MANAGE}/jobs/{job.id}/").status_code == 204 and boss.delete(event).status_code == 204


def test_dashboard_shows_events_and_next_shift(donor, job):
    join(donor, shift(job))
    data = donor.get("/api/v1/dashboard/").data
    assert (data["events"][0]["name"], data["next_shift"]["job"]) == ("Food drive", "Desk")


# --- Coordinators ---


def test_coordinator_creates_a_job_and_shift(boss, donor, job):
    response = boss.post(f"{MANAGE}/", {"campaign": str(job.campaign_id), "name": "Kitchen", "is_published": True})
    assert response.status_code == 201, response.data
    jobs = f"{MANAGE}/jobs/{response.data['id']}/"
    future = timezone.localtime() + timedelta(days=5)
    ok = {"starts_at": future.strftime("%Y-%m-%dT%H:%M"), "hours": "2.5", "places": 4}
    for bad in ({"places": 0}, {"hours": "0"}, {"hours": "25"}, {"starts_at": "soon"}):
        assert boss.post(jobs, {**ok, **bad}).status_code == 400
    assert boss.post(jobs, {**ok, "starts_at": "2020-01-01T10:00"}).status_code == 409
    assert boss.post(jobs, ok).data["hours"] == 2.5
    row = next(j for j in boss.get(f"{MANAGE}/").data["results"] if j["name"] == "Kitchen")
    assert (row["shifts"], row["open"]) == (1, 4)
    assert donor.get(f"{API}/").data["open"][0]["job"] == "Kitchen"


def test_moving_a_shift_tells_volunteers_but_more_places_does_not(boss, donor, other, job):
    s = shift(job)
    join(donor, s), join(other, s)
    emails()
    url = f"{MANAGE}/shifts/{s.id}/"
    same = {"starts_at": s.starts_at.isoformat(), "hours": "3", "places": 5}
    assert boss.put(url, same).status_code == 200
    assert "2 people" in str(boss.put(url, {**same, "places": 1}).data)
    assert len(emails()) == 2
    assert boss.put(url, {**same, "starts_at": (s.starts_at + timedelta(days=1)).isoformat()}).status_code == 200
    assert emails()[2:] == ["volunteer_changed"] * 2


def test_empty_shift_is_deleted_and_a_joined_one_is_cancelled(boss, donor, job):
    empty, joined = shift(job), shift(job, days=5)
    assert boss.delete(f"{MANAGE}/shifts/{empty.id}/").status_code == 204
    join(donor, joined)
    emails()
    assert boss.delete(f"{MANAGE}/shifts/{joined.id}/").status_code == 409  # Needs a reason
    assert boss.delete(f"{MANAGE}/shifts/{joined.id}/", {"reason": "Snow"}).status_code == 204
    assert VolunteerShift.objects.get().cancel_reason == "Snow"
    assert donor.get(f"{API}/").data["coming"] == []
    assert emails()[-1] == "volunteer_cancelled" and "Snow" in MessageQueue.objects.first().body


def test_coordinator_adds_and_removes_people(boss, donor, other, job):
    job.is_published = False
    job.save()
    s = shift(job, places=1)
    roster = f"{MANAGE}/shifts/{s.id}/roster/"
    assert boss.get("/api/v1/donor/search/?q=amina").data["results"][0]["id"] == str(donor.user.id)
    assert boss.post(roster, {"volunteer_id": str(donor.user.id)}).status_code == 204
    assert boss.post(roster, {"volunteer_id": str(donor.user.id)}).status_code == 409
    assert boss.post(roster, {"volunteer_id": str(other.user.id)}).status_code == 409
    assert boss.post(roster, {"volunteer_id": str(boss.user.id)}).status_code == 400  # Not a donor
    [row] = boss.get(f"{MANAGE}/shifts/{s.id}/").data["roster"]
    assert boss.delete(f"{roster}{row['id']}/").status_code == 204
    assert boss.get(f"{MANAGE}/shifts/{s.id}/").data["roster"] == []


def test_attendance_and_report(boss, donor, other, job):
    s, later = shift(job), shift(job, days=9, places=4)
    join(donor, s), join(other, s), join(donor, later)
    rows = {r["email"]: r["id"] for r in boss.get(f"{MANAGE}/shifts/{s.id}/").data["roster"]}
    url = f"{MANAGE}/shifts/{s.id}/roster/"
    came = {"id": rows["donor@example.com"], "status": "completed"}
    assert boss.patch(url, {"rows": [came]}).status_code == 409  # Not started
    start_now(s)

    today = timezone.localdate()
    report_url = f"{MANAGE}/report/?start={today - timedelta(days=2)}&end={today + timedelta(days=30)}"
    assert boss.get(report_url).data["to_record"] == 2
    missed = {"id": rows["other@example.com"], "status": "no_show", "hours": "9"}
    assert boss.patch(url, {"rows": [came, missed]}).status_code == 204
    assert boss.patch(url, {"rows": [{**came, "hours": "25"}]}).status_code == 400
    assert ShiftSignup.objects.get(status="no_show").hours is None

    report = boss.get(report_url).data
    assert {k: report[k] for k in ("open", "confirmed", "to_record", "completed", "no_shows", "hours")} == {
        "open": 3, "confirmed": 1, "to_record": 0, "completed": 1, "no_shows": 1, "hours": 3.0,
    }
    assert (report["jobs"][0]["shifts"], report["jobs"][0]["filled"], report["jobs"][0]["places"]) == (2, 3, 6)
    boss.patch(url, {"rows": [{**came, "hours": "1.5"}]})
    assert donor.get(f"{API}/").data["hours"] == 1.5
    assert boss.get(f"{MANAGE}/report/?start=2026-02-01&end=2026-01-01").status_code == 400


def test_attendance_for_a_different_shift_is_refused(boss, donor, job):
    a, b = shift(job), shift(job, days=8)
    join(donor, b)
    start_now(a)
    row = {"id": str(ShiftSignup.objects.get().id), "status": "completed"}
    assert boss.patch(f"{MANAGE}/shifts/{a.id}/roster/", {"rows": [row]}).status_code == 409


# --- Reminders ---


def test_one_reminder_the_day_before(donor, other, job):
    soon, far = shift(job, days=0.9), shift(job, days=3)
    join(donor, soon), join(donor, far), join(other, soon)
    # Only this donor joined long enough ago to need reminding
    ShiftSignup.objects.filter(volunteer=donor.user).update(joined_at=timezone.now() - timedelta(days=5))
    emails()
    remind_volunteers()
    remind_volunteers()
    assert emails().count("volunteer_reminder") == 1
    assert MessageQueue.objects.filter(template_key="volunteer_reminder").get().recipient_email == "donor@example.com"


def test_no_reminder_after_leaving(donor, job):
    s = shift(job, days=0.9)
    join(donor, s)
    ShiftSignup.objects.update(joined_at=timezone.now() - timedelta(days=5))
    remind_volunteers()
    donor.delete(f"{API}/shifts/{s.id}/signup/")
    assert emails() == ["volunteer_left"]


@pytest.mark.django_db(transaction=True, databases=["default"])
def test_last_place_goes_to_one_person_when_many_click_at_once(job, monkeypatch):
    monkeypatch.setattr(OutboxEvent, "delivery_task", None)
    s = shift(job, places=1)
    people = [PortalUser.objects.create_user(f"p{i}@example.com") for i in range(6)]
    barrier, results = threading.Barrier(6), []

    def click(user):
        barrier.wait()
        try:
            volunteering.join(s.id, user)
            results.append("in")
        except volunteering.NotPossible as exc:
            results.append(str(exc))
        finally:
            connection.close()

    threads = [threading.Thread(target=click, args=(p,)) for p in people]
    [t.start() for t in threads], [t.join() for t in threads]
    assert sorted(results) == ["This shift is full."] * 5 + ["in"]
