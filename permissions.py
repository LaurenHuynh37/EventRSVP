"""Who is allowed to see and change an event.

The security core of EventRSVP, deliberately tiny: pure functions over plain
dicts. No database, no Flask, no clock -- the same inputs always give the
same answer, so the tests run instantly with no Supabase connection.

The dicts they read look like:
    actor = {"id": "u1", "email": "alice@example.com"}
    event = {"id": "e1", "hostId": "u1", "title": "..."}
    invitedUserIds = ["u2", "u5"]   # registered users the host invited
"""


def canViewEvent(actor, event, invitedUserIds):
    """True if this actor may read the event: the host, or someone invited."""
    if actor["id"] == event["hostId"]:
        return True
    return actor["id"] in invitedUserIds


def canManageEvent(actor, event):
    """True if this actor may edit, delete, or invite/revoke guests.

    Only the host. Being invited lets you SEE the event and reply to it,
    never change it.
    """
    return actor["id"] == event["hostId"]


def canViewGuestList(actor, event):
    """True if this actor may see who else was invited and how they replied.

    Host only. This is its own function (not "canViewEvent") because the
    answers differ: an invitee can see the event but not the guest list.
    """
    return actor["id"] == event["hostId"]
