"""What the server writes to its log -- and, just as important, what it never does.

Secrets must stay out: an invite token in a URL is a credential, so a log
line containing one would let anyone who reads the logs reply as that guest.
"""

import logging

import httpx
import pytest
from postgrest.exceptions import APIError

import app as flaskApp
from fake_repository import FakeRepository

STARTS_AT = "2099-12-01T18:00:00+00:00"
SECRET_TOKEN = "super-secret-invite-token-abc123"


@pytest.fixture
def repo(monkeypatch):
    repo = FakeRepository()
    for name in ("alice", "bob"):
        repo.addProfile(name, f"{name}@example.com")
    monkeypatch.setattr(flaskApp, "getRepo", lambda: repo)
    return repo


@pytest.fixture
def client(repo, caplog):
    caplog.set_level(logging.DEBUG)
    flaskApp.app.config["TESTING"] = True
    return flaskApp.app.test_client()


def login(userId):
    return {"Authorization": f"Bearer token-{userId}"}


def test_every_api_request_is_logged_with_its_route_pattern(client, caplog):
    client.get("/api/events", headers=login("alice"))
    assert "GET /api/events -> 200" in caplog.text


def test_an_invite_token_in_the_url_never_reaches_the_log(client, caplog):
    response = client.get(f"/api/invites/{SECRET_TOKEN}")
    assert response.status_code == 404
    assert "GET /api/invites/<token> -> 404" in caplog.text
    assert SECRET_TOKEN not in caplog.text


def test_a_bearer_token_never_reaches_the_log(client, caplog):
    client.get("/api/events", headers={"Authorization": f"Bearer {SECRET_TOKEN}"})
    assert "UNAUTHORIZED" in caplog.text
    assert SECRET_TOKEN not in caplog.text


def test_business_events_are_logged_by_id_without_emails(client, caplog):
    event = client.post(
        "/api/events",
        json={"title": "Party", "startsAt": STARTS_AT, "timeZone": "Europe/London", "capacity": 1},
        headers=login("alice"),
    ).get_json()
    invite = client.post(f"/api/events/{event['id']}/invites", json={"email": "bob@example.com"}, headers=login("alice")).get_json()
    client.put(f"/api/events/{event['id']}/rsvp", json={"status": "yes"}, headers=login("bob"))

    assert f"event {event['id']} created by alice" in caplog.text
    assert f"attendee {invite['id']} invited (registered)" in caplog.text
    assert f"attendee {invite['id']} replied yes" in caplog.text
    assert f"attendee {invite['id']} is now going" in caplog.text
    assert "bob@example.com" not in caplog.text
    assert invite["inviteToken"] not in caplog.text


def test_a_supabase_failure_is_logged_and_answered_with_json_503(client, repo, monkeypatch, caplog):
    def failingQuery(token):
        raise APIError({"message": "connection refused", "code": "PGRST000", "hint": None, "details": None})

    monkeypatch.setattr(repo, "getAttendeeByToken", failingQuery)
    response = client.get(f"/api/invites/{SECRET_TOKEN}")

    assert response.status_code == 503
    assert response.get_json()["error"]["code"] == "DATABASE_UNAVAILABLE"
    assert "Supabase request failed: GET /api/invites/<token> (PGRST000: connection refused)" in caplog.text
    assert "Traceback" in caplog.text
    assert SECRET_TOKEN not in caplog.text


def test_a_network_failure_reaching_supabase_counts_as_a_supabase_failure(client, repo, monkeypatch, caplog):
    def unreachable():
        raise httpx.ConnectError("Name or service not known")

    monkeypatch.setattr(repo, "listAllEvents", unreachable)
    response = client.get("/api/events", headers=login("alice"))

    assert response.status_code == 503
    assert "Supabase request failed: GET /api/events" in caplog.text


def test_a_bug_in_our_own_code_is_logged_and_answered_with_json_500(client, repo, monkeypatch, caplog):
    def broken():
        raise KeyError("oops")

    monkeypatch.setattr(repo, "listAllEvents", broken)
    response = client.get("/api/events", headers=login("alice"))

    assert response.status_code == 500
    assert response.get_json()["error"]["code"] == "INTERNAL_ERROR"
    assert "Unhandled error: GET /api/events" in caplog.text
    assert "KeyError" in caplog.text
