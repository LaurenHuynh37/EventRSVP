import itertools
from datetime import datetime, timedelta, timezone

import pytest

import events
from events import BadRequest, NotFound, PermissionDenied
from fake_repository import FakeRepository

STARTS_AT = "2099-12-01T18:00:00+00:00"  # far future, so these tests never go stale
TIME_ZONE = "Europe/London"


# Reply order decides who gets a seat, so tests need a clock that ticks
# forward one second per call -- a real clock could hand two replies the
# same instant.
@pytest.fixture(autouse=True)
def fakeClock(monkeypatch):
    ticks = itertools.count()
    start = datetime(2026, 1, 1, tzinfo=timezone.utc)
    monkeypatch.setattr(events, "utcNow", lambda: (start + timedelta(seconds=next(ticks))).isoformat())


@pytest.fixture
def repo():
    repo = FakeRepository()
    for name in ("alice", "bob", "carol", "dave", "erin"):
        repo.addProfile(name, f"{name}@example.com")
    return repo


def actor(repo, userId):
    return repo.getProfile(userId)


def makeEvent(repo, hostId="alice", **fields):
    fields.setdefault("title", "Launch party")
    fields.setdefault("startsAt", STARTS_AT)
    fields.setdefault("timeZone", TIME_ZONE)
    return events.createEvent(actor(repo, hostId), fields, repo)


def invite(repo, event, email, hostId="alice"):
    return events.inviteGuest(actor(repo, hostId), event["id"], email, repo)


def reply(repo, event, userId, status):
    return events.setRsvp(actor(repo, userId), event["id"], status, repo)


def statusOf(repo, event, userId):
    return events.getMyRsvp(actor(repo, userId), event["id"], repo)["status"]


# ---------- createEvent ----------


def test_create_event_is_hosted_by_the_actor_and_gets_defaults(repo):
    event = makeEvent(repo)
    assert event["hostId"] == "alice"
    assert event["title"] == "Launch party"
    assert event["description"] == ""
    assert event["location"] == ""
    assert event["capacity"] is None


def test_create_event_trims_the_title(repo):
    assert makeEvent(repo, title="  Party  ")["title"] == "Party"


@pytest.mark.parametrize(
    "fields",
    [
        {"startsAt": STARTS_AT, "timeZone": TIME_ZONE},  # no title,
        {"title": "   ", "startsAt": STARTS_AT, "timeZone": TIME_ZONE},
        {"title": 5, "startsAt": STARTS_AT, "timeZone": TIME_ZONE},
        {"title": "x" * 201, "startsAt": STARTS_AT, "timeZone": TIME_ZONE},
        {"title": "Party", "timeZone": TIME_ZONE},  # no startsAt,
        {"title": "Party", "startsAt": "next tuesday", "timeZone": TIME_ZONE},
        {"title": "Party", "startsAt": 12345, "timeZone": TIME_ZONE},
        {"title": "Party", "startsAt": "2026-12-01T18:00:00", "timeZone": TIME_ZONE},  # no timezone: 6pm where?,
        {"title": "Party", "startsAt": "2026-12-01", "timeZone": TIME_ZONE},
        {"title": "Party", "startsAt": STARTS_AT, "description": 5, "timeZone": TIME_ZONE},
        {"title": "Party", "startsAt": STARTS_AT, "description": "x" * 10001, "timeZone": TIME_ZONE},
        {"title": "Party", "startsAt": STARTS_AT, "location": 5, "timeZone": TIME_ZONE},
        {"title": "Party", "startsAt": STARTS_AT, "location": "x" * 201, "timeZone": TIME_ZONE},
    ],
)
def test_create_event_rejects_bad_fields(repo, fields):
    with pytest.raises(BadRequest):
        events.createEvent(actor(repo, "alice"), fields, repo)


def test_create_event_rejects_a_body_that_is_not_an_object(repo):
    with pytest.raises(BadRequest):
        events.createEvent(actor(repo, "alice"), None, repo)
    with pytest.raises(BadRequest):
        events.createEvent(actor(repo, "alice"), ["title"], repo)


def test_create_event_cannot_choose_its_host(repo):
    with pytest.raises(BadRequest):
        events.createEvent(actor(repo, "alice"), {"title": "x", "startsAt": STARTS_AT, "timeZone": TIME_ZONE, "hostId": "bob"}, repo)


@pytest.mark.parametrize("capacity", [0, -1, 1.5, "2", True, False, [2]])
def test_create_event_rejects_an_invalid_capacity(repo, capacity):
    # True is an int in Python, so without an explicit check capacity=True
    # would quietly become a one-seat event.
    with pytest.raises(BadRequest):
        makeEvent(repo, capacity=capacity)


def test_create_event_accepts_a_positive_capacity_or_none(repo):
    assert makeEvent(repo, capacity=2)["capacity"] == 2
    assert makeEvent(repo, capacity=None)["capacity"] is None


# ---------- getEvent ----------


def test_host_and_invitee_can_get_the_event(repo):
    event = makeEvent(repo)
    invite(repo, event, "bob@example.com")
    assert events.getEvent(actor(repo, "alice"), event["id"], repo)["id"] == event["id"]
    assert events.getEvent(actor(repo, "bob"), event["id"], repo)["id"] == event["id"]


def test_stranger_gets_not_found_for_an_event(repo):
    event = makeEvent(repo)
    with pytest.raises(NotFound):
        events.getEvent(actor(repo, "carol"), event["id"], repo)


def test_a_hidden_event_and_a_missing_event_raise_the_same_error(repo):
    event = makeEvent(repo)
    messages = []
    for eventId in (event["id"], "no-such-event"):
        with pytest.raises(NotFound) as caught:
            events.getEvent(actor(repo, "carol"), eventId, repo)
        messages.append(str(caught.value))
    assert messages[0] == messages[1]


# ---------- listEvents ----------


def test_list_events_returns_events_you_host_or_are_invited_to(repo):
    mine = makeEvent(repo, hostId="bob", title="Bob's own")
    invitedTo = makeEvent(repo, hostId="alice", title="Alice's, Bob invited")
    invite(repo, invitedTo, "bob@example.com")
    makeEvent(repo, hostId="alice", title="Alice's, nobody invited")
    makeEvent(repo, hostId="carol", title="Carol's")

    listed = events.listEvents(actor(repo, "bob"), repo)
    assert {e["id"] for e in listed} == {mine["id"], invitedTo["id"]}


# ---------- updateEvent ----------


def test_host_can_update_their_event(repo):
    event = makeEvent(repo)
    updated = events.updateEvent(actor(repo, "alice"), event["id"], {"title": "New title"}, repo)
    assert updated["title"] == "New title"
    assert updated["startsAt"] == STARTS_AT  # untouched fields stay


def test_invitee_updating_the_event_is_permission_denied(repo):
    event = makeEvent(repo)
    invite(repo, event, "bob@example.com")
    with pytest.raises(PermissionDenied):
        events.updateEvent(actor(repo, "bob"), event["id"], {"title": "Hijacked"}, repo)


def test_stranger_updating_the_event_is_not_found(repo):
    event = makeEvent(repo)
    with pytest.raises(NotFound):
        events.updateEvent(actor(repo, "carol"), event["id"], {"title": "Hijacked"}, repo)


def test_update_with_nothing_to_change_is_a_bad_request(repo):
    event = makeEvent(repo)
    with pytest.raises(BadRequest):
        events.updateEvent(actor(repo, "alice"), event["id"], {}, repo)


def test_update_with_an_invalid_field_is_a_bad_request(repo):
    event = makeEvent(repo)
    with pytest.raises(BadRequest):
        events.updateEvent(actor(repo, "alice"), event["id"], {"capacity": 0}, repo)


def test_update_can_clear_the_capacity(repo):
    event = makeEvent(repo, capacity=2)
    updated = events.updateEvent(actor(repo, "alice"), event["id"], {"capacity": None}, repo)
    assert updated["capacity"] is None


def test_raising_capacity_promotes_waitlisted_guests(repo):
    event = makeEvent(repo, capacity=1)
    for name in ("bob", "carol"):
        invite(repo, event, f"{name}@example.com")
        reply(repo, event, name, "yes")
    assert statusOf(repo, event, "carol") == "waitlisted"

    events.updateEvent(actor(repo, "alice"), event["id"], {"capacity": 2}, repo)
    assert statusOf(repo, event, "carol") == "going"


def test_lowering_capacity_bumps_the_latest_guest_to_the_waitlist(repo):
    event = makeEvent(repo, capacity=2)
    for name in ("bob", "carol"):
        invite(repo, event, f"{name}@example.com")
        reply(repo, event, name, "yes")

    events.updateEvent(actor(repo, "alice"), event["id"], {"capacity": 1}, repo)
    assert statusOf(repo, event, "bob") == "going"
    assert statusOf(repo, event, "carol") == "waitlisted"


def test_update_without_a_capacity_change_leaves_seats_alone(repo):
    event = makeEvent(repo, capacity=1)
    for name in ("bob", "carol"):
        invite(repo, event, f"{name}@example.com")
        reply(repo, event, name, "yes")
    events.updateEvent(actor(repo, "alice"), event["id"], {"title": "Renamed"}, repo)
    assert statusOf(repo, event, "bob") == "going"
    assert statusOf(repo, event, "carol") == "waitlisted"


# ---------- deleteEvent ----------


def test_host_can_delete_their_event_and_its_invites_go_with_it(repo):
    event = makeEvent(repo)
    invite(repo, event, "bob@example.com")
    events.deleteEvent(actor(repo, "alice"), event["id"], repo)
    assert repo.getEvent(event["id"]) is None
    assert repo.getAttendees(event["id"]) == []


def test_invitee_deleting_the_event_is_permission_denied(repo):
    event = makeEvent(repo)
    invite(repo, event, "bob@example.com")
    with pytest.raises(PermissionDenied):
        events.deleteEvent(actor(repo, "bob"), event["id"], repo)
    assert repo.getEvent(event["id"]) is not None


def test_stranger_deleting_the_event_is_not_found(repo):
    event = makeEvent(repo)
    with pytest.raises(NotFound):
        events.deleteEvent(actor(repo, "carol"), event["id"], repo)


# ---------- inviteGuest ----------


def test_inviting_a_registered_user_links_their_account_and_issues_a_token(repo):
    event = makeEvent(repo)
    guest = invite(repo, event, "bob@example.com")
    assert guest["userId"] == "bob"
    assert guest["email"] == "bob@example.com"
    assert guest["status"] == "pending"
    assert len(guest["inviteToken"]) >= 32


def test_inviting_an_unregistered_email_still_issues_a_token(repo):
    event = makeEvent(repo)
    guest = invite(repo, event, "newcomer@example.com")
    assert guest["userId"] is None
    assert len(guest["inviteToken"]) >= 32


def test_every_invite_gets_a_different_token(repo):
    event = makeEvent(repo)
    tokens = {invite(repo, event, f"{name}@example.com")["inviteToken"] for name in ("bob", "carol", "dave")}
    assert len(tokens) == 3


def test_invite_email_is_trimmed_and_lowercased(repo):
    event = makeEvent(repo)
    guest = invite(repo, event, "  BOB@Example.COM ")
    assert guest["email"] == "bob@example.com"
    assert guest["userId"] == "bob"


def test_inviting_the_same_address_twice_is_a_bad_request(repo):
    event = makeEvent(repo)
    invite(repo, event, "bob@example.com")
    with pytest.raises(BadRequest):
        invite(repo, event, "BOB@example.com")


def test_the_host_cannot_invite_themselves(repo):
    event = makeEvent(repo)
    with pytest.raises(BadRequest):
        invite(repo, event, "alice@example.com")


@pytest.mark.parametrize("email", [None, "", "   ", 5, "not-an-email", "a@", "@b.com"])
def test_inviting_without_a_usable_email_is_a_bad_request(repo, email):
    event = makeEvent(repo)
    with pytest.raises(BadRequest):
        invite(repo, event, email)


def test_invitee_inviting_someone_is_permission_denied(repo):
    event = makeEvent(repo)
    invite(repo, event, "bob@example.com")
    with pytest.raises(PermissionDenied):
        invite(repo, event, "carol@example.com", hostId="bob")


def test_stranger_inviting_to_an_event_is_not_found(repo):
    event = makeEvent(repo)
    with pytest.raises(NotFound):
        invite(repo, event, "carol@example.com", hostId="carol")


# ---------- listAttendees (the guest list) ----------


def test_host_can_list_the_guest_list(repo):
    event = makeEvent(repo)
    invite(repo, event, "bob@example.com")
    invite(repo, event, "newcomer@example.com")
    guests = events.listAttendees(actor(repo, "alice"), event["id"], repo)
    assert {g["email"] for g in guests} == {"bob@example.com", "newcomer@example.com"}


def test_invitee_cannot_see_the_guest_list(repo):
    event = makeEvent(repo)
    invite(repo, event, "bob@example.com")
    with pytest.raises(PermissionDenied):
        events.listAttendees(actor(repo, "bob"), event["id"], repo)


def test_stranger_cannot_see_the_guest_list(repo):
    event = makeEvent(repo)
    with pytest.raises(NotFound):
        events.listAttendees(actor(repo, "carol"), event["id"], repo)


# ---------- revokeInvite ----------


def test_host_can_revoke_an_invite(repo):
    event = makeEvent(repo)
    guest = invite(repo, event, "bob@example.com")
    events.revokeInvite(actor(repo, "alice"), event["id"], guest["id"], repo)
    assert repo.getAttendees(event["id"]) == []
    with pytest.raises(NotFound):
        events.getEvent(actor(repo, "bob"), event["id"], repo)


def test_revoking_a_going_guest_promotes_the_first_waitlisted_guest(repo):
    event = makeEvent(repo, capacity=1)
    guests = {}
    for name in ("bob", "carol", "dave"):
        guests[name] = invite(repo, event, f"{name}@example.com")
        reply(repo, event, name, "yes")
    assert [statusOf(repo, event, n) for n in ("bob", "carol", "dave")] == ["going", "waitlisted", "waitlisted"]

    events.revokeInvite(actor(repo, "alice"), event["id"], guests["bob"]["id"], repo)
    assert statusOf(repo, event, "carol") == "going"
    assert statusOf(repo, event, "dave") == "waitlisted"


def test_revoking_an_unknown_invite_is_not_found(repo):
    event = makeEvent(repo)
    with pytest.raises(NotFound):
        events.revokeInvite(actor(repo, "alice"), event["id"], "no-such-invite", repo)


def test_cannot_revoke_an_invite_that_belongs_to_another_event(repo):
    mine = makeEvent(repo, title="Mine")
    other = makeEvent(repo, title="Other")
    guest = invite(repo, other, "bob@example.com")
    with pytest.raises(NotFound):
        events.revokeInvite(actor(repo, "alice"), mine["id"], guest["id"], repo)
    assert len(repo.getAttendees(other["id"])) == 1


def test_invitee_cannot_revoke_an_invite(repo):
    event = makeEvent(repo)
    guest = invite(repo, event, "bob@example.com")
    with pytest.raises(PermissionDenied):
        events.revokeInvite(actor(repo, "bob"), event["id"], guest["id"], repo)


def test_stranger_cannot_revoke_an_invite(repo):
    event = makeEvent(repo)
    guest = invite(repo, event, "bob@example.com")
    with pytest.raises(NotFound):
        events.revokeInvite(actor(repo, "carol"), event["id"], guest["id"], repo)


# ---------- setRsvp (logged-in invitee) ----------


def test_yes_with_room_is_going(repo):
    event = makeEvent(repo, capacity=2)
    invite(repo, event, "bob@example.com")
    assert reply(repo, event, "bob", "yes")["status"] == "going"


def test_yes_on_a_full_event_is_waitlisted_not_an_error(repo):
    event = makeEvent(repo, capacity=1)
    for name in ("bob", "carol"):
        invite(repo, event, f"{name}@example.com")
    assert reply(repo, event, "bob", "yes")["status"] == "going"
    assert reply(repo, event, "carol", "yes")["status"] == "waitlisted"


def test_yes_with_no_capacity_is_always_going(repo):
    event = makeEvent(repo)
    for name in ("bob", "carol", "dave"):
        invite(repo, event, f"{name}@example.com")
        assert reply(repo, event, name, "yes")["status"] == "going"


def test_no_is_declined_and_maybe_is_maybe(repo):
    event = makeEvent(repo, capacity=1)
    for name in ("bob", "carol"):
        invite(repo, event, f"{name}@example.com")
    assert reply(repo, event, "bob", "no")["status"] == "declined"
    assert reply(repo, event, "carol", "maybe")["status"] == "maybe"


def test_maybe_does_not_use_a_seat(repo):
    event = makeEvent(repo, capacity=1)
    for name in ("bob", "carol"):
        invite(repo, event, f"{name}@example.com")
    reply(repo, event, "bob", "maybe")
    assert reply(repo, event, "carol", "yes")["status"] == "going"


def test_dropping_out_promotes_the_first_waitlisted_guest(repo):
    event = makeEvent(repo, capacity=2)
    for name in ("bob", "carol", "dave"):
        invite(repo, event, f"{name}@example.com")
        reply(repo, event, name, "yes")
    assert statusOf(repo, event, "dave") == "waitlisted"

    reply(repo, event, "bob", "no")
    assert statusOf(repo, event, "bob") == "declined"
    assert statusOf(repo, event, "dave") == "going"


@pytest.mark.parametrize("requested", ["going", "waitlisted", "pending", "declined", "YES", "", None, 5])
def test_a_client_cannot_ask_for_a_status_only_the_server_may_set(repo, requested):
    event = makeEvent(repo, capacity=1)
    invite(repo, event, "bob@example.com")
    with pytest.raises(BadRequest):
        reply(repo, event, "bob", requested)
    assert statusOf(repo, event, "bob") == "pending"


def test_saying_yes_again_keeps_your_place_in_the_queue(repo):
    event = makeEvent(repo, capacity=1)
    for name in ("bob", "carol"):
        invite(repo, event, f"{name}@example.com")
        reply(repo, event, name, "yes")
    reply(repo, event, "bob", "yes")  # a repeat must not send bob to the back
    assert statusOf(repo, event, "bob") == "going"
    assert statusOf(repo, event, "carol") == "waitlisted"


def test_switching_from_maybe_to_yes_joins_the_back_of_the_queue(repo):
    event = makeEvent(repo, capacity=1)
    for name in ("bob", "carol", "dave"):
        invite(repo, event, f"{name}@example.com")
    reply(repo, event, "bob", "yes")  # going
    reply(repo, event, "carol", "yes")  # waitlisted, first in line
    reply(repo, event, "dave", "maybe")
    reply(repo, event, "dave", "yes")  # waitlisted, behind carol

    reply(repo, event, "bob", "no")
    assert statusOf(repo, event, "carol") == "going"
    assert statusOf(repo, event, "dave") == "waitlisted"


def test_changing_your_mind_from_no_to_yes_works(repo):
    event = makeEvent(repo, capacity=1)
    invite(repo, event, "bob@example.com")
    reply(repo, event, "bob", "no")
    assert reply(repo, event, "bob", "yes")["status"] == "going"


def test_rsvp_to_an_event_you_were_never_invited_to_is_not_found(repo):
    event = makeEvent(repo)
    with pytest.raises(NotFound):
        reply(repo, event, "carol", "yes")


def test_the_host_has_no_rsvp_of_their_own(repo):
    event = makeEvent(repo)
    with pytest.raises(NotFound):
        reply(repo, event, "alice", "yes")


def test_a_guest_only_ever_changes_their_own_reply(repo):
    event = makeEvent(repo, capacity=2)
    for name in ("bob", "carol"):
        invite(repo, event, f"{name}@example.com")
    reply(repo, event, "bob", "no")
    assert statusOf(repo, event, "carol") == "pending"


# ---------- getMyRsvp ----------


def test_my_rsvp_starts_pending(repo):
    event = makeEvent(repo)
    invite(repo, event, "bob@example.com")
    mine = events.getMyRsvp(actor(repo, "bob"), event["id"], repo)
    assert mine["status"] == "pending"
    assert mine["email"] == "bob@example.com"


def test_my_rsvp_does_not_leak_other_guests_or_the_invite_token(repo):
    event = makeEvent(repo)
    invite(repo, event, "bob@example.com")
    mine = events.getMyRsvp(actor(repo, "bob"), event["id"], repo)
    assert set(mine) == {"id", "eventId", "email", "name", "status"}


def test_my_rsvp_without_an_invite_is_not_found(repo):
    event = makeEvent(repo)
    with pytest.raises(NotFound):
        events.getMyRsvp(actor(repo, "carol"), event["id"], repo)


# ---------- the invite link (no login) ----------


def test_invite_link_shows_the_event_and_my_reply(repo):
    event = makeEvent(repo)
    guest = invite(repo, event, "newcomer@example.com")
    result = events.getInviteByToken(guest["inviteToken"], repo)
    assert result["event"]["id"] == event["id"]
    assert result["rsvp"]["status"] == "pending"
    assert result["rsvp"]["email"] == "newcomer@example.com"


def test_an_unknown_invite_token_is_not_found(repo):
    with pytest.raises(NotFound):
        events.getInviteByToken("not-a-real-token", repo)
    with pytest.raises(NotFound):
        events.setRsvpByToken("not-a-real-token", "yes", None, repo)


def test_an_unregistered_guest_can_rsvp_through_their_link(repo):
    event = makeEvent(repo, capacity=1)
    guest = invite(repo, event, "newcomer@example.com")
    rsvp = events.setRsvpByToken(guest["inviteToken"], "yes", "Newt", repo)
    assert rsvp["status"] == "going"
    assert rsvp["name"] == "Newt"


def test_a_link_guest_is_waitlisted_when_the_event_is_full(repo):
    event = makeEvent(repo, capacity=1)
    invite(repo, event, "bob@example.com")
    reply(repo, event, "bob", "yes")
    guest = invite(repo, event, "newcomer@example.com")
    assert events.setRsvpByToken(guest["inviteToken"], "yes", None, repo)["status"] == "waitlisted"


def test_a_link_guest_is_promoted_when_a_seat_frees(repo):
    event = makeEvent(repo, capacity=1)
    invite(repo, event, "bob@example.com")
    reply(repo, event, "bob", "yes")
    guest = invite(repo, event, "newcomer@example.com")
    events.setRsvpByToken(guest["inviteToken"], "yes", None, repo)

    reply(repo, event, "bob", "no")
    assert events.getInviteByToken(guest["inviteToken"], repo)["rsvp"]["status"] == "going"


def test_a_registered_guest_can_also_use_their_link(repo):
    event = makeEvent(repo)
    guest = invite(repo, event, "bob@example.com")
    assert events.setRsvpByToken(guest["inviteToken"], "no", None, repo)["status"] == "declined"
    assert statusOf(repo, event, "bob") == "declined"


def test_a_link_rsvp_rejects_statuses_only_the_server_may_set(repo):
    event = makeEvent(repo)
    guest = invite(repo, event, "newcomer@example.com")
    with pytest.raises(BadRequest):
        events.setRsvpByToken(guest["inviteToken"], "going", None, repo)


@pytest.mark.parametrize("name", [5, ["x"], "x" * 101])
def test_a_link_rsvp_rejects_a_bad_name(repo, name):
    event = makeEvent(repo)
    guest = invite(repo, event, "newcomer@example.com")
    with pytest.raises(BadRequest):
        events.setRsvpByToken(guest["inviteToken"], "yes", name, repo)


def test_a_link_rsvp_without_a_name_keeps_the_existing_one(repo):
    event = makeEvent(repo)
    guest = invite(repo, event, "newcomer@example.com")
    events.setRsvpByToken(guest["inviteToken"], "maybe", "Newt", repo)
    assert events.setRsvpByToken(guest["inviteToken"], "yes", None, repo)["name"] == "Newt"


def test_a_revoked_link_stops_working(repo):
    event = makeEvent(repo)
    guest = invite(repo, event, "newcomer@example.com")
    events.revokeInvite(actor(repo, "alice"), event["id"], guest["id"], repo)
    with pytest.raises(NotFound):
        events.getInviteByToken(guest["inviteToken"], repo)


def test_a_link_to_a_deleted_event_stops_working(repo):
    event = makeEvent(repo)
    guest = invite(repo, event, "newcomer@example.com")
    events.deleteEvent(actor(repo, "alice"), event["id"], repo)
    with pytest.raises(NotFound):
        events.getInviteByToken(guest["inviteToken"], repo)


# ---------- listEvents: what each row says about you ----------


def listedById(repo, userId):
    return {e["id"]: e for e in events.listEvents(actor(repo, userId), repo)}


def test_a_hosted_event_in_the_list_has_role_host_and_seat_counts(repo):
    event = makeEvent(repo, capacity=1)
    for name in ("bob", "carol", "dave"):
        invite(repo, event, f"{name}@example.com")
    reply(repo, event, "bob", "yes")
    reply(repo, event, "carol", "yes")
    reply(repo, event, "dave", "maybe")

    row = listedById(repo, "alice")[event["id"]]
    assert row["role"] == "host"
    assert row["counts"] == {"going": 1, "waitlisted": 1, "maybe": 1, "declined": 0, "pending": 0}
    assert "myStatus" not in row


def test_an_invited_event_in_the_list_has_role_guest_and_your_own_status(repo):
    event = makeEvent(repo, capacity=1)
    for name in ("bob", "carol"):
        invite(repo, event, f"{name}@example.com")
    reply(repo, event, "bob", "yes")
    reply(repo, event, "carol", "yes")

    assert listedById(repo, "bob")[event["id"]]["myStatus"] == "going"
    assert listedById(repo, "carol")[event["id"]]["myStatus"] == "waitlisted"
    assert listedById(repo, "bob")[event["id"]]["role"] == "guest"


def test_a_guests_list_row_never_carries_counts_or_other_guests(repo):
    # The guest list is host-only; seat counts would leak how many others replied.
    event = makeEvent(repo)
    invite(repo, event, "bob@example.com")
    row = listedById(repo, "bob")[event["id"]]
    assert "counts" not in row
    assert set(row) == {"id", "hostId", "title", "description", "location", "startsAt", "timeZone", "capacity",
                        "createdAt", "updatedAt", "role", "myStatus"}


def test_the_list_still_leaves_out_events_you_have_nothing_to_do_with(repo):
    makeEvent(repo, hostId="alice")
    assert listedById(repo, "carol") == {}


# ---------- the start time must be in the future ----------


@pytest.fixture
def noon(monkeypatch):
    """Freeze "now" at 12:00 UTC on 1 June 2026."""
    monkeypatch.setattr(events, "utcNow", lambda: "2026-06-01T12:00:00+00:00")


@pytest.mark.parametrize(
    "startsAt",
    [
        "1998-05-04T10:00:00+00:00",  # long ago
        "2026-05-31T12:00:00+00:00",  # yesterday
        "2026-06-01T11:59:59+00:00",  # one second ago
        "2026-06-01T12:00:00+00:00",  # right now: not in the future
        "2026-06-01T13:30:00+02:00",  # 11:30 UTC -- looks later than noon, but is earlier
    ],
)
def test_create_event_rejects_a_start_that_is_not_in_the_future(repo, noon, startsAt):
    with pytest.raises(BadRequest, match="startsAt must be in the future"):
        makeEvent(repo, startsAt=startsAt)


@pytest.mark.parametrize(
    "startsAt",
    [
        "2026-06-01T12:00:01+00:00",  # one second from now
        "2026-06-01T13:30:00-02:00",  # 15:30 UTC -- the offset is honoured
        "2099-12-01T18:00:00+00:00",
    ],
)
def test_create_event_accepts_a_start_in_the_future(repo, noon, startsAt):
    assert makeEvent(repo, startsAt=startsAt)["startsAt"] == startsAt


def test_a_past_start_creates_nothing(repo, noon):
    with pytest.raises(BadRequest):
        makeEvent(repo, startsAt="1998-05-04T10:00:00+00:00")
    assert repo.listAllEvents() == []


def test_moving_an_event_to_a_past_time_is_rejected(repo, noon):
    event = makeEvent(repo)
    with pytest.raises(BadRequest, match="startsAt must be in the future"):
        events.updateEvent(actor(repo, "alice"), event["id"], {"startsAt": "1998-05-04T10:00:00+00:00"}, repo)
    assert repo.getEvent(event["id"])["startsAt"] == STARTS_AT


def test_moving_an_event_to_another_future_time_is_allowed(repo, noon):
    event = makeEvent(repo)
    updated = events.updateEvent(actor(repo, "alice"), event["id"], {"startsAt": "2099-12-02T18:00:00+00:00"}, repo)
    assert updated["startsAt"] == "2099-12-02T18:00:00+00:00"


class TestAnEventThatHasAlreadyStarted:
    """The host must still be able to fix a typo in an event that is under way
    or over. Only MOVING its start into the past is refused."""

    @pytest.fixture
    def started(self, repo, monkeypatch):
        event = makeEvent(repo, startsAt="2026-02-01T00:00:00+00:00")  # created when "now" was January
        monkeypatch.setattr(events, "utcNow", lambda: "2026-03-01T00:00:00+00:00")  # ...it is now March
        return event

    def test_other_fields_can_still_be_edited(self, repo, started):
        updated = events.updateEvent(actor(repo, "alice"), started["id"], {"title": "Fixed typo"}, repo)
        assert updated["title"] == "Fixed typo"

    def test_a_form_that_resends_the_unchanged_start_is_fine(self, repo, started):
        fields = {"title": "Fixed typo", "startsAt": "2026-02-01T00:00:00+00:00", "timeZone": TIME_ZONE}
        assert events.updateEvent(actor(repo, "alice"), started["id"], fields, repo)["title"] == "Fixed typo"

    def test_the_same_moment_written_with_another_offset_counts_as_unchanged(self, repo, started):
        fields = {"startsAt": "2026-02-01T01:00:00+01:00"}  # the same instant as 00:00 UTC
        events.updateEvent(actor(repo, "alice"), started["id"], fields, repo)

    def test_moving_it_to_a_different_past_time_is_refused(self, repo, started):
        with pytest.raises(BadRequest, match="startsAt must be in the future"):
            events.updateEvent(actor(repo, "alice"), started["id"], {"startsAt": "2026-02-15T00:00:00+00:00"}, repo)


# ---------- time zones ----------


def test_create_event_stores_the_time_zone(repo):
    assert makeEvent(repo, timeZone="Asia/Tokyo")["timeZone"] == "Asia/Tokyo"


def test_create_event_requires_a_time_zone(repo):
    with pytest.raises(BadRequest, match="timeZone"):
        events.createEvent(actor(repo, "alice"), {"title": "Party", "startsAt": STARTS_AT}, repo)


@pytest.mark.parametrize(
    "name",
    [
        "UTC", "Europe/London", "America/Argentina/Buenos_Aires", "Pacific/Auckland",
        # browsers still report some places under older names; both spellings must work
        "Asia/Kolkata", "Asia/Calcutta", "Asia/Kathmandu", "Asia/Katmandu", "Europe/Kyiv", "Europe/Kiev",
    ],
)
def test_create_event_accepts_real_time_zone_names(repo, name):
    assert makeEvent(repo, timeZone=name)["timeZone"] == name


@pytest.mark.parametrize("name", ["Mars/Olympus_Mons", "", "  ", "europe/london", "GMT+3", "../etc/passwd", "x" * 100, 5, None, ["UTC"]])
def test_create_event_rejects_anything_that_is_not_a_time_zone_name(repo, name):
    with pytest.raises(BadRequest, match="timeZone must be a valid time zone"):
        makeEvent(repo, timeZone=name)


def test_the_time_zone_can_be_changed_later(repo):
    event = makeEvent(repo)
    updated = events.updateEvent(actor(repo, "alice"), event["id"], {"timeZone": "Asia/Tokyo"}, repo)
    assert updated["timeZone"] == "Asia/Tokyo"
    assert updated["startsAt"] == STARTS_AT  # the moment itself does not move


def test_an_invalid_time_zone_cannot_be_set_later(repo):
    event = makeEvent(repo)
    with pytest.raises(BadRequest, match="timeZone"):
        events.updateEvent(actor(repo, "alice"), event["id"], {"timeZone": "Mars/Olympus_Mons"}, repo)
