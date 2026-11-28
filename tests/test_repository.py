import inspect
from types import SimpleNamespace

import repository
from fake_repository import FakeRepository
from repository import SupabaseRepository
from supabase import AuthApiError

# Methods that exist only so tests can set up data; the real database has
# sign-up for that.
TEST_ONLY_METHODS = {"addProfile"}


def publicMethods(cls):
    """{method name: [parameter names after self]} for every public method."""
    methods = {}
    for name, function in inspect.getmembers(cls, predicate=inspect.isfunction):
        if not name.startswith("_") and name not in TEST_ONLY_METHODS:
            parameters = list(inspect.signature(function).parameters)
            methods[name] = parameters[1:]
    return methods


class ExplodingClient:
    """A Supabase client that fails the test if anything queries it."""

    def table(self, name):
        raise AssertionError(f"Should not have queried table {name!r}.")


class FakeAuthClient:
    """A Supabase client whose auth.get_user either answers or raises."""

    def __init__(self, user=None, error=None):
        self.auth = self
        self.user = user
        self.error = error

    def get_user(self, token):
        if self.error:
            raise self.error
        return SimpleNamespace(user=self.user)


class RecordingClient:
    """Records every update() the repository sends, as (table, values, ids)."""

    def __init__(self):
        self.updates = []

    def table(self, name):
        return RecordingQuery(self, name)


class RecordingQuery:
    def __init__(self, client, tableName):
        self.client = client
        self.tableName = tableName
        self.values = None

    def update(self, values):
        self.values = values
        return self

    def in_(self, column, ids):
        self.client.updates.append((self.tableName, self.values, sorted(ids)))
        return self

    def execute(self):
        return SimpleNamespace(data=[])


# ---------- the fake and the real repository must match ----------


def test_fake_and_real_repository_have_the_same_methods():
    # If events.py starts calling a repo method that only one of them has,
    # the tests would pass against the fake and crash against the real thing.
    assert set(publicMethods(FakeRepository)) == set(publicMethods(SupabaseRepository))


def test_fake_and_real_repository_take_the_same_parameters():
    assert publicMethods(FakeRepository) == publicMethods(SupabaseRepository)


# ---------- row <-> dict translation ----------


def test_event_from_row_converts_snake_case_columns_to_camel_case():
    row = {
        "id": "e1",
        "host_id": "alice",
        "title": "Launch party",
        "description": "Cake",
        "location": "HQ",
        "starts_at": "2026-12-01T18:00:00+00:00",
        "time_zone": "Europe/London",
        "capacity": 2,
        "created_at": "2026-01-01T00:00:00+00:00",
        "updated_at": "2026-01-02T00:00:00+00:00",
    }
    assert repository.eventFromRow(row) == {
        "id": "e1",
        "hostId": "alice",
        "title": "Launch party",
        "description": "Cake",
        "location": "HQ",
        "startsAt": "2026-12-01T18:00:00+00:00",
        "timeZone": "Europe/London",
        "capacity": 2,
        "createdAt": "2026-01-01T00:00:00+00:00",
        "updatedAt": "2026-01-02T00:00:00+00:00",
    }


def test_attendee_from_row_converts_snake_case_columns_to_camel_case():
    row = {
        "id": "a1",
        "event_id": "e1",
        "user_id": None,
        "email": "dave@example.com",
        "name": None,
        "status": "pending",
        "invite_token": "tok",
        "responded_at": None,
        "created_at": "2026-01-01T00:00:00+00:00",
    }
    assert repository.attendeeFromRow(row) == {
        "id": "a1",
        "eventId": "e1",
        "userId": None,
        "email": "dave@example.com",
        "name": None,
        "status": "pending",
        "inviteToken": "tok",
        "respondedAt": None,
        "createdAt": "2026-01-01T00:00:00+00:00",
    }


def test_event_columns_converts_camel_case_fields_to_snake_case_columns():
    assert repository.eventColumns({"title": "Party", "startsAt": "x", "timeZone": "UTC", "capacity": None}) == {
        "title": "Party",
        "starts_at": "x",
        "time_zone": "UTC",
        "capacity": None,
    }


def test_attendee_columns_converts_camel_case_fields_to_snake_case_columns():
    assert repository.attendeeColumns({"status": "going", "respondedAt": "x", "name": "Dave"}) == {
        "status": "going",
        "responded_at": "x",
        "name": "Dave",
    }


# ---------- malformed ids ----------


def test_get_event_with_a_malformed_id_returns_none_without_querying():
    # Postgres raises on a non-UUID, which would turn a junk URL into a 500.
    assert SupabaseRepository(ExplodingClient()).getEvent("no-such-event") is None


def test_get_attendees_with_a_malformed_event_id_returns_an_empty_list_without_querying():
    assert SupabaseRepository(ExplodingClient()).getAttendees("no-such-event") == []


def test_get_attendee_for_user_with_malformed_ids_returns_none_without_querying():
    assert SupabaseRepository(ExplodingClient()).getAttendeeForUser("nope", "nope") is None


def test_get_invited_user_ids_with_a_malformed_event_id_returns_an_empty_list_without_querying():
    assert SupabaseRepository(ExplodingClient()).getInvitedUserIds("no-such-event") == []


def test_get_invited_event_ids_with_a_malformed_user_id_returns_an_empty_set_without_querying():
    assert SupabaseRepository(ExplodingClient()).getInvitedEventIds("nope") == set()


def test_remove_attendee_with_a_malformed_id_does_nothing_without_querying():
    SupabaseRepository(ExplodingClient()).removeAttendee("no-such-attendee")


def test_delete_event_with_a_malformed_id_does_nothing_without_querying():
    SupabaseRepository(ExplodingClient()).deleteEvent("no-such-event")


# ---------- writing many statuses at once ----------


def test_set_attendee_statuses_sends_one_update_per_distinct_status():
    client = RecordingClient()
    ids = ["11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222",
           "33333333-3333-3333-3333-333333333333"]
    SupabaseRepository(client).setAttendeeStatuses({ids[0]: "going", ids[1]: "going", ids[2]: "waitlisted"})
    assert sorted(client.updates, key=lambda u: u[1]["status"]) == [
        ("attendees", {"status": "going"}, sorted(ids[:2])),
        ("attendees", {"status": "waitlisted"}, [ids[2]]),
    ]


def test_set_attendee_statuses_with_nothing_to_change_sends_nothing():
    SupabaseRepository(ExplodingClient()).setAttendeeStatuses({})


# ---------- verifying a login token ----------


def test_get_user_id_from_token_returns_the_users_id():
    client = FakeAuthClient(user=SimpleNamespace(id="user-123"))
    assert SupabaseRepository(client).getUserIdFromToken("a-token") == "user-123"


def test_get_user_id_from_token_returns_none_when_supabase_rejects_the_token():
    # An expired or forged token makes Supabase raise; that means "not logged in".
    client = FakeAuthClient(error=AuthApiError("Invalid JWT", 401, "bad_jwt"))
    assert SupabaseRepository(client).getUserIdFromToken("a-token") is None


def test_get_user_id_from_token_returns_none_when_there_is_no_user():
    assert SupabaseRepository(FakeAuthClient(user=None)).getUserIdFromToken("a-token") is None


def test_get_user_id_from_token_does_not_hide_a_network_failure_as_a_bad_token():
    # Only auth errors mean "bad token". If Supabase is unreachable, that is a
    # server problem and should surface as one, not as a misleading 401.
    client = FakeAuthClient(error=ConnectionError("network down"))
    try:
        SupabaseRepository(client).getUserIdFromToken("a-token")
    except ConnectionError:
        return
    raise AssertionError("A network failure should not be swallowed.")
