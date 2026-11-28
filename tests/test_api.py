import itertools
from datetime import datetime, timedelta, timezone

import pytest

import app as flaskApp
import events
from fake_repository import FakeRepository

STARTS_AT = "2099-12-01T18:00:00+00:00"  # far future, so these tests never go stale


@pytest.fixture(autouse=True)
def fakeClock(monkeypatch):
    ticks = itertools.count()
    start = datetime(2026, 1, 1, tzinfo=timezone.utc)
    monkeypatch.setattr(events, "utcNow", lambda: (start + timedelta(seconds=next(ticks))).isoformat())


# The whole stack runs for real -- token check, permissions, service layer,
# Flask -- and only the database is swapped for FakeRepository. "Logging in"
# as someone is just sending "Authorization: Bearer token-<their id>".
@pytest.fixture
def repo(monkeypatch):
    repo = FakeRepository()
    for name in ("alice", "bob", "carol", "dave"):
        repo.addProfile(name, f"{name}@example.com")
    monkeypatch.setattr(flaskApp, "getRepo", lambda: repo)
    return repo


@pytest.fixture
def client(repo):
    flaskApp.app.config["TESTING"] = True
    return flaskApp.app.test_client()


def loginAs(userId):
    return {"Authorization": f"Bearer token-{userId}"}


def createEvent(client, userId="alice", **fields):
    fields.setdefault("title", "Launch party")
    fields.setdefault("startsAt", STARTS_AT)
    fields.setdefault("timeZone", "Europe/London")
    response = client.post("/api/events", json=fields, headers=loginAs(userId))
    assert response.status_code == 201
    return response.get_json()


def invite(client, event, email, hostId="alice"):
    return client.post(f"/api/events/{event['id']}/invites", json={"email": email}, headers=loginAs(hostId))


def rsvp(client, event, userId, status):
    return client.put(f"/api/events/{event['id']}/rsvp", json={"status": status}, headers=loginAs(userId))


def errorCode(response):
    return response.get_json()["error"]["code"]


# ---------- logging in ----------


def test_request_with_no_token_gets_401(client):
    response = client.get("/api/events")
    assert response.status_code == 401
    assert errorCode(response) == "UNAUTHORIZED"


def test_request_with_an_unknown_token_gets_401(client):
    response = client.get("/api/events", headers={"Authorization": "Bearer not-a-real-token"})
    assert response.status_code == 401


def test_request_with_a_non_bearer_header_gets_401(client):
    assert client.get("/api/events", headers={"Authorization": "Basic token-alice"}).status_code == 401


def test_every_login_route_requires_a_login(client):
    assert client.post("/api/events", json={"title": "x"}).status_code == 401
    assert client.get("/api/events").status_code == 401
    assert client.get("/api/events/e1").status_code == 401
    assert client.patch("/api/events/e1", json={"title": "x"}).status_code == 401
    assert client.delete("/api/events/e1").status_code == 401
    assert client.post("/api/events/e1/invites", json={"email": "a@b.com"}).status_code == 401
    assert client.get("/api/events/e1/invites").status_code == 401
    assert client.delete("/api/events/e1/invites/a1").status_code == 401
    assert client.put("/api/events/e1/rsvp", json={"status": "yes"}).status_code == 401
    assert client.get("/api/events/e1/rsvp").status_code == 401


# ---------- POST /events ----------


def test_post_event_creates_an_event_hosted_by_the_logged_in_user(client):
    response = client.post("/api/events", json={"title": "Party", "startsAt": STARTS_AT, "timeZone": "Europe/London", "capacity": 2}, headers=loginAs("alice"))
    assert response.status_code == 201
    event = response.get_json()
    assert event["hostId"] == "alice"
    assert event["capacity"] == 2


def test_post_event_without_a_title_gets_400(client):
    response = client.post("/api/events", json={"startsAt": STARTS_AT, "timeZone": "Europe/London"}, headers=loginAs("alice"))
    assert response.status_code == 400
    assert errorCode(response) == "BAD_REQUEST"


def test_post_event_with_a_body_that_is_not_json_gets_400(client):
    response = client.post("/api/events", data="not json", headers=loginAs("alice"))
    assert response.status_code == 400
    assert errorCode(response) == "BAD_REQUEST"


def test_post_event_cannot_choose_its_host(client):
    response = client.post(
        "/api/events", json={"title": "x", "startsAt": STARTS_AT, "timeZone": "Europe/London", "hostId": "carol"}, headers=loginAs("alice")
    )
    assert response.status_code == 400


# ---------- GET /events and GET /events/<id> ----------


def test_get_events_lists_only_events_the_user_hosts_or_is_invited_to(client):
    mine = createEvent(client, "bob", title="Bob's own")
    invitedTo = createEvent(client, "alice", title="Bob invited")
    invite(client, invitedTo, "bob@example.com")
    createEvent(client, "alice", title="Nobody invited")

    response = client.get("/api/events", headers=loginAs("bob"))
    assert response.status_code == 200
    assert {e["id"] for e in response.get_json()["events"]} == {mine["id"], invitedTo["id"]}


def test_invitee_can_get_the_event(client):
    event = createEvent(client)
    invite(client, event, "bob@example.com")
    response = client.get(f"/api/events/{event['id']}", headers=loginAs("bob"))
    assert response.status_code == 200
    assert response.get_json()["id"] == event["id"]


def test_stranger_gets_404_for_an_event(client):
    event = createEvent(client)
    response = client.get(f"/api/events/{event['id']}", headers=loginAs("carol"))
    assert response.status_code == 404
    assert errorCode(response) == "NOT_FOUND"


def test_a_hidden_event_and_a_missing_event_give_identical_responses(client):
    event = createEvent(client)
    hidden = client.get(f"/api/events/{event['id']}", headers=loginAs("carol"))
    missing = client.get("/api/events/no-such-event", headers=loginAs("carol"))
    assert hidden.status_code == missing.status_code == 404
    assert hidden.get_json() == missing.get_json()


# ---------- PATCH / DELETE ----------


def test_host_can_patch_their_event(client):
    event = createEvent(client)
    response = client.patch(f"/api/events/{event['id']}", json={"title": "New"}, headers=loginAs("alice"))
    assert response.status_code == 200
    assert response.get_json()["title"] == "New"


def test_invitee_patching_the_event_gets_403(client):
    event = createEvent(client)
    invite(client, event, "bob@example.com")
    response = client.patch(f"/api/events/{event['id']}", json={"title": "Hijacked"}, headers=loginAs("bob"))
    assert response.status_code == 403
    assert errorCode(response) == "PERMISSION_DENIED"


def test_stranger_patching_the_event_gets_404(client):
    event = createEvent(client)
    assert client.patch(f"/api/events/{event['id']}", json={"title": "x"}, headers=loginAs("carol")).status_code == 404


def test_patch_with_an_invalid_field_gets_400(client):
    event = createEvent(client)
    assert client.patch(f"/api/events/{event['id']}", json={"capacity": 0}, headers=loginAs("alice")).status_code == 400


def test_host_can_delete_their_event(client):
    event = createEvent(client)
    assert client.delete(f"/api/events/{event['id']}", headers=loginAs("alice")).status_code == 204
    assert client.get(f"/api/events/{event['id']}", headers=loginAs("alice")).status_code == 404


def test_invitee_deleting_the_event_gets_403(client):
    event = createEvent(client)
    invite(client, event, "bob@example.com")
    assert client.delete(f"/api/events/{event['id']}", headers=loginAs("bob")).status_code == 403
    assert client.get(f"/api/events/{event['id']}", headers=loginAs("alice")).status_code == 200


# ---------- invites ----------


def test_host_can_invite_and_gets_the_token_back(client):
    event = createEvent(client)
    response = invite(client, event, "bob@example.com")
    assert response.status_code == 201
    body = response.get_json()
    assert body["email"] == "bob@example.com"
    assert body["userId"] == "bob"
    assert body["status"] == "pending"
    assert len(body["inviteToken"]) >= 32


def test_inviting_without_an_email_gets_400(client):
    event = createEvent(client)
    response = client.post(f"/api/events/{event['id']}/invites", json={}, headers=loginAs("alice"))
    assert response.status_code == 400


def test_inviting_the_same_address_twice_gets_400(client):
    event = createEvent(client)
    invite(client, event, "bob@example.com")
    assert invite(client, event, "bob@example.com").status_code == 400


def test_invitee_inviting_someone_gets_403(client):
    event = createEvent(client)
    invite(client, event, "bob@example.com")
    assert invite(client, event, "carol@example.com", hostId="bob").status_code == 403


def test_stranger_inviting_gets_404(client):
    event = createEvent(client)
    assert invite(client, event, "carol@example.com", hostId="carol").status_code == 404


def test_host_can_read_the_guest_list(client):
    event = createEvent(client)
    invite(client, event, "bob@example.com")
    response = client.get(f"/api/events/{event['id']}/invites", headers=loginAs("alice"))
    assert response.status_code == 200
    assert [g["email"] for g in response.get_json()["invites"]] == ["bob@example.com"]


def test_invitee_reading_the_guest_list_gets_403(client):
    event = createEvent(client)
    invite(client, event, "bob@example.com")
    response = client.get(f"/api/events/{event['id']}/invites", headers=loginAs("bob"))
    assert response.status_code == 403
    assert errorCode(response) == "PERMISSION_DENIED"


def test_stranger_reading_the_guest_list_gets_404(client):
    event = createEvent(client)
    assert client.get(f"/api/events/{event['id']}/invites", headers=loginAs("carol")).status_code == 404


def test_host_can_revoke_an_invite(client):
    event = createEvent(client)
    guest = invite(client, event, "bob@example.com").get_json()
    response = client.delete(f"/api/events/{event['id']}/invites/{guest['id']}", headers=loginAs("alice"))
    assert response.status_code == 204
    assert client.get(f"/api/events/{event['id']}", headers=loginAs("bob")).status_code == 404


def test_invitee_revoking_an_invite_gets_403(client):
    event = createEvent(client)
    guest = invite(client, event, "bob@example.com").get_json()
    response = client.delete(f"/api/events/{event['id']}/invites/{guest['id']}", headers=loginAs("bob"))
    assert response.status_code == 403


def test_revoking_an_unknown_invite_gets_404(client):
    event = createEvent(client)
    assert client.delete(f"/api/events/{event['id']}/invites/nope", headers=loginAs("alice")).status_code == 404


# ---------- replying while logged in ----------


def test_invitee_can_reply_yes(client):
    event = createEvent(client, capacity=2)
    invite(client, event, "bob@example.com")
    response = rsvp(client, event, "bob", "yes")
    assert response.status_code == 200
    assert response.get_json()["status"] == "going"


def test_a_full_event_waitlists_with_200_not_an_error(client):
    event = createEvent(client, capacity=1)
    for name in ("bob", "carol"):
        invite(client, event, f"{name}@example.com")
    rsvp(client, event, "bob", "yes")
    response = rsvp(client, event, "carol", "yes")
    assert response.status_code == 200
    assert response.get_json()["status"] == "waitlisted"


def test_replying_with_a_server_only_status_gets_400(client):
    event = createEvent(client)
    invite(client, event, "bob@example.com")
    for status in ("going", "waitlisted"):
        response = rsvp(client, event, "bob", status)
        assert response.status_code == 400
        assert errorCode(response) == "BAD_REQUEST"


def test_replying_with_no_json_body_gets_400(client):
    event = createEvent(client)
    invite(client, event, "bob@example.com")
    response = client.put(f"/api/events/{event['id']}/rsvp", data="nope", headers=loginAs("bob"))
    assert response.status_code == 400


def test_replying_to_an_event_you_were_not_invited_to_gets_404(client):
    event = createEvent(client)
    assert rsvp(client, event, "carol", "yes").status_code == 404


def test_invitee_can_read_their_own_reply(client):
    event = createEvent(client)
    invite(client, event, "bob@example.com")
    rsvp(client, event, "bob", "maybe")
    response = client.get(f"/api/events/{event['id']}/rsvp", headers=loginAs("bob"))
    assert response.status_code == 200
    assert response.get_json()["status"] == "maybe"
    assert "inviteToken" not in response.get_json()


def test_reading_a_reply_you_do_not_have_gets_404(client):
    event = createEvent(client)
    assert client.get(f"/api/events/{event['id']}/rsvp", headers=loginAs("carol")).status_code == 404


# ---------- the invite link: no login at all ----------


def test_invite_link_works_with_no_authorization_header(client):
    event = createEvent(client)
    token = invite(client, event, "newcomer@example.com").get_json()["inviteToken"]
    response = client.get(f"/api/invites/{token}")
    assert response.status_code == 200
    assert response.get_json()["event"]["id"] == event["id"]
    assert response.get_json()["rsvp"]["status"] == "pending"


def test_unregistered_guest_can_reply_through_their_link(client):
    event = createEvent(client, capacity=1)
    token = invite(client, event, "newcomer@example.com").get_json()["inviteToken"]
    response = client.put(f"/api/invites/{token}/rsvp", json={"status": "yes", "name": "Newt"})
    assert response.status_code == 200
    assert response.get_json()["status"] == "going"
    assert response.get_json()["name"] == "Newt"


def test_a_bad_link_token_is_a_flat_404(client):
    assert client.get("/api/invites/not-a-real-token").status_code == 404
    assert client.put("/api/invites/not-a-real-token/rsvp", json={"status": "yes"}).status_code == 404


def test_link_reply_with_a_server_only_status_gets_400(client):
    event = createEvent(client)
    token = invite(client, event, "newcomer@example.com").get_json()["inviteToken"]
    assert client.put(f"/api/invites/{token}/rsvp", json={"status": "going"}).status_code == 400


def test_a_link_does_not_expose_other_guests_or_tokens(client):
    event = createEvent(client)
    invite(client, event, "bob@example.com")
    token = invite(client, event, "newcomer@example.com").get_json()["inviteToken"]
    body = client.get(f"/api/invites/{token}").get_json()
    assert set(body["rsvp"]) == {"id", "eventId", "email", "name", "status"}


def test_a_revoked_link_stops_working(client):
    event = createEvent(client)
    guest = invite(client, event, "newcomer@example.com").get_json()
    client.delete(f"/api/events/{event['id']}/invites/{guest['id']}", headers=loginAs("alice"))
    assert client.get(f"/api/invites/{guest['inviteToken']}").status_code == 404


# ---------- the whole story, end to end ----------


def test_the_full_rsvp_scenario(client):
    """A 2-seat event; alice and bob take the seats; an unregistered guest on a
    link is waitlisted, then promoted when bob drops out. Only the host can
    ever see the guest list."""
    event = createEvent(client, "carol", title="Launch party", capacity=2)
    eventUrl = f"/api/events/{event['id']}"
    invite(client, event, "alice@example.com", hostId="carol")
    invite(client, event, "bob@example.com", hostId="carol")
    daveToken = invite(client, event, "dave-without-account@example.com", hostId="carol").get_json()["inviteToken"]

    assert rsvp(client, event, "alice", "yes").get_json()["status"] == "going"
    assert rsvp(client, event, "bob", "yes").get_json()["status"] == "going"

    # The unregistered guest opens their link with no login and the event is full.
    replyUrl = f"/api/invites/{daveToken}/rsvp"
    assert client.put(replyUrl, json={"status": "yes", "name": "Dave"}).get_json()["status"] == "waitlisted"

    # Bob drops out; the waitlisted guest is promoted without lifting a finger.
    assert rsvp(client, event, "bob", "no").get_json()["status"] == "declined"
    assert client.get(f"/api/invites/{daveToken}").get_json()["rsvp"]["status"] == "going"

    # Alice can see the event but not who else is coming.
    assert client.get(eventUrl, headers=loginAs("alice")).status_code == 200
    assert client.get(f"{eventUrl}/invites", headers=loginAs("alice")).status_code == 403

    # The host sees all three, with the final statuses.
    guests = client.get(f"{eventUrl}/invites", headers=loginAs("carol")).get_json()["invites"]
    assert {g["email"]: g["status"] for g in guests} == {
        "alice@example.com": "going",
        "bob@example.com": "declined",
        "dave-without-account@example.com": "going",
    }
