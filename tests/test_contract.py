"""The response shapes the web front end relies on.

contract/api-shapes.json is shared with the front end: its types and test
fixtures are built from the same file. If a real response gains, loses or
renames a key, this fails here -- before the front end silently breaks.
"""

import json
from pathlib import Path

import pytest

import app as flaskApp
from fake_repository import FakeRepository

CONTRACT = json.loads((Path(__file__).parent.parent / "contract" / "api-shapes.json").read_text())
STARTS_AT = "2099-12-01T18:00:00+00:00"


def keysOf(name):
    return set(CONTRACT[name])


@pytest.fixture
def client(monkeypatch):
    repo = FakeRepository()
    for name in ("alice", "bob"):
        repo.addProfile(name, f"{name}@example.com")
    monkeypatch.setattr(flaskApp, "getRepo", lambda: repo)
    monkeypatch.setattr(flaskApp, "load_dotenv", lambda: None)
    monkeypatch.setenv("Supabase_URL", "https://example-project.supabase.co")
    monkeypatch.setenv("Supabase_Anon_Key", "sb_publishable_abc")
    flaskApp.app.config["TESTING"] = True
    return flaskApp.app.test_client()


def login(userId):
    return {"Authorization": f"Bearer token-{userId}"}


@pytest.fixture
def scenario(client):
    """alice hosts an event; bob (registered) and a link guest are invited."""
    event = client.post("/api/events", json={"title": "Party", "startsAt": STARTS_AT, "timeZone": "Europe/London", "capacity": 1},
                        headers=login("alice")).get_json()
    bob = client.post(f"/api/events/{event['id']}/invites", json={"email": "bob@example.com"},
                      headers=login("alice")).get_json()
    link = client.post(f"/api/events/{event['id']}/invites", json={"email": "new@example.com"},
                       headers=login("alice")).get_json()
    return {"event": event, "bob": bob, "link": link}


def test_the_contract_examples_agree_with_each_other():
    # The nested copies in inviteLink and the list items extend the base shapes.
    assert keysOf("inviteLink") == {"event", "rsvp"}
    assert set(CONTRACT["inviteLink"]["event"]) == keysOf("event")
    assert set(CONTRACT["inviteLink"]["rsvp"]) == keysOf("rsvp")
    assert keysOf("hostListItem") == keysOf("event") | {"role", "counts"}
    assert keysOf("guestListItem") == keysOf("event") | {"role", "myStatus"}


def test_create_event_returns_the_event_shape(client):
    response = client.post("/api/events", json={"title": "Party", "startsAt": STARTS_AT, "timeZone": "Europe/London"}, headers=login("alice"))
    assert set(response.get_json()) == keysOf("event")


def test_get_event_and_patch_event_return_the_event_shape(client, scenario):
    eventId = scenario["event"]["id"]
    assert set(client.get(f"/api/events/{eventId}", headers=login("bob")).get_json()) == keysOf("event")
    patched = client.patch(f"/api/events/{eventId}", json={"title": "New"}, headers=login("alice"))
    assert set(patched.get_json()) == keysOf("event")


def test_the_event_list_returns_host_and_guest_shapes(client, scenario):
    hosted = client.get("/api/events", headers=login("alice")).get_json()["events"][0]
    invited = client.get("/api/events", headers=login("bob")).get_json()["events"][0]
    assert set(hosted) == keysOf("hostListItem")
    assert set(hosted["counts"]) == set(CONTRACT["hostListItem"]["counts"])
    assert set(invited) == keysOf("guestListItem")


def test_invite_and_guest_list_return_the_guest_shape(client, scenario):
    assert set(scenario["link"]) == keysOf("guest")
    listed = client.get(f"/api/events/{scenario['event']['id']}/invites", headers=login("alice")).get_json()
    assert set(listed["invites"][0]) == keysOf("guest")


def test_rsvp_endpoints_return_the_rsvp_shape(client, scenario):
    eventId = scenario["event"]["id"]
    put = client.put(f"/api/events/{eventId}/rsvp", json={"status": "yes"}, headers=login("bob"))
    assert set(put.get_json()) == keysOf("rsvp")
    assert set(client.get(f"/api/events/{eventId}/rsvp", headers=login("bob")).get_json()) == keysOf("rsvp")


def test_invite_link_endpoints_return_the_link_and_rsvp_shapes(client, scenario):
    token = scenario["link"]["inviteToken"]
    link = client.get(f"/api/invites/{token}").get_json()
    assert set(link) == keysOf("inviteLink")
    assert set(link["event"]) == keysOf("event")
    assert set(link["rsvp"]) == keysOf("rsvp")
    reply = client.put(f"/api/invites/{token}/rsvp", json={"status": "yes", "name": "Newt"})
    assert set(reply.get_json()) == keysOf("rsvp")


def test_config_returns_the_config_shape(client):
    assert set(client.get("/api/config").get_json()) == keysOf("config")


def test_errors_return_the_error_shape(client):
    body = client.get("/api/events").get_json()  # not logged in
    assert set(body) == {"error"}
    assert set(body["error"]) == set(CONTRACT["error"]["error"])
