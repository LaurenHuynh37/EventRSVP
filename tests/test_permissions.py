from permissions import canManageEvent, canViewEvent, canViewGuestList


# Small builders so each test only spells out the one detail it cares about.
def makeActor(actorId):
    return {"id": actorId, "email": f"{actorId}@example.com"}


def makeEvent(hostId="alice"):
    return {"id": "e1", "hostId": hostId, "title": "Launch party"}


# ---------- canViewEvent ----------


def test_host_can_view_their_own_event():
    assert canViewEvent(makeActor("alice"), makeEvent(hostId="alice"), []) is True


def test_invited_user_can_view_the_event():
    assert canViewEvent(makeActor("bob"), makeEvent(hostId="alice"), ["bob"]) is True


def test_stranger_cannot_view_the_event():
    assert canViewEvent(makeActor("carol"), makeEvent(hostId="alice"), []) is False


def test_being_invited_someone_else_does_not_let_you_view():
    # Guards against a "list is non-empty" bug: the list must contain THIS actor.
    assert canViewEvent(makeActor("carol"), makeEvent(hostId="alice"), ["bob"]) is False


def test_uninvited_user_cannot_view_the_event_after_the_invite_is_revoked():
    event = makeEvent(hostId="alice")
    assert canViewEvent(makeActor("bob"), event, ["bob"]) is True
    assert canViewEvent(makeActor("bob"), event, []) is False


# ---------- canManageEvent ----------


def test_host_can_manage_their_event():
    assert canManageEvent(makeActor("alice"), makeEvent(hostId="alice")) is True


def test_invited_user_cannot_manage_the_event():
    assert canManageEvent(makeActor("bob"), makeEvent(hostId="alice")) is False


def test_stranger_cannot_manage_the_event():
    assert canManageEvent(makeActor("carol"), makeEvent(hostId="alice")) is False


# ---------- canViewGuestList ----------


def test_host_can_view_the_guest_list():
    assert canViewGuestList(makeActor("alice"), makeEvent(hostId="alice")) is True


def test_invited_user_cannot_view_the_guest_list():
    # Being allowed to see the event is NOT being allowed to see who else is coming.
    assert canViewGuestList(makeActor("bob"), makeEvent(hostId="alice")) is False


def test_stranger_cannot_view_the_guest_list():
    assert canViewGuestList(makeActor("carol"), makeEvent(hostId="alice")) is False
