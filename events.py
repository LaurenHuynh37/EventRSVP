"""The service layer: what EventRSVP actually does, minus HTTP and minus Supabase.

Every function that acts for a logged-in user takes the `actor` FIRST and
asks permissions.py whether they're allowed before touching anything.
Putting the check inside the function -- rather than trusting each route to
remember it -- is what makes a forgotten permission check hard to write.

The database is never imported. Each function is handed a `repo` object, so
tests pass in tests/fake_repository.py and app.py passes in the real
Supabase one.

Errors are plain exceptions with no idea what HTTP is; app.py maps them to
status codes. The rule for which error a caller gets:

    can't VIEW the event (or it doesn't exist)  ->  NotFound
    can view it, but isn't allowed to change it  ->  PermissionDenied

The first case deliberately looks identical whether the event is missing or
merely hidden, so nobody can probe which ids are real.

Two kinds of guest reply, one rule. A registered guest replies logged in
(setRsvp); anyone holding their private invite link replies with no account
(setRsvpByToken). Both end in the same applyRsvp, so the capacity and
waitlist rules in rsvp.py can't differ between them.
"""

import logging
import re
import secrets
from datetime import datetime, timezone
from functools import lru_cache
from zoneinfo import available_timezones

from permissions import canManageEvent, canViewEvent, canViewGuestList
from rsvp import REQUESTABLE, STATUS_FOR_REQUEST, countByStatus, intentOf, settle

MAX_TITLE_LENGTH = 200
MAX_DESCRIPTION_LENGTH = 10000
MAX_LOCATION_LENGTH = 200
MAX_NAME_LENGTH = 100
MAX_TIME_ZONE_LENGTH = 64

# The only fields a client may set. Anything else -- hostId above all -- is
# rejected rather than quietly ignored, so a bad request is loud.
EDITABLE_FIELDS = {"title", "description", "location", "startsAt", "timeZone", "capacity"}

# Deliberately loose: something@something. Real validation is the invite
# email actually arriving, which is the front end's job.
EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+$")

# app.py configures logging. Here we only record what HAPPENED (created,
# invited, replied, promoted), by id -- never emails, names or tokens.
# Rejected requests aren't logged here: app.py logs every error once.
log = logging.getLogger(__name__)


class EventError(Exception):
    """Base class for errors app.py knows how to turn into an HTTP response."""


class NotFound(EventError):
    """The thing doesn't exist, or the actor isn't allowed to know that it does."""


class PermissionDenied(EventError):
    """The actor can see this, but isn't allowed to do that."""


class BadRequest(EventError):
    """The request's input wasn't valid."""


def utcNow():
    """The current time as an ISO string. A function (not an inline call) so
    tests can swap in a clock that ticks forward one second per call -- reply
    order decides who gets a seat, and a real clock could give two replies
    the same instant."""
    return datetime.now(timezone.utc).isoformat()


# ---------- validation ----------


@lru_cache(maxsize=1)
def knownTimeZones():
    """Every IANA zone name this server knows (Europe/London, Asia/Tokyo, UTC ...).
    Scanning the system's zone database is slow, so it is done once."""
    return frozenset(available_timezones())


def isValidTimeZone(value):
    """A real zone NAME. Offsets like "GMT+3" are refused on purpose: a name
    knows about daylight saving, an offset does not."""
    return isinstance(value, str) and len(value) <= MAX_TIME_ZONE_LENGTH and value in knownTimeZones()


def instant(timestamp):
    """An ISO-8601 string with a zone, as a timezone-aware datetime, so two
    times written with different offsets compare as the moments they are."""
    return datetime.fromisoformat(timestamp)


def requireFuture(startsAt):
    """An event can't start in the past (or right now). The comparison is
    between exact moments, so the offset in `startsAt` is honoured."""
    if instant(startsAt) <= instant(utcNow()):
        raise BadRequest("startsAt must be in the future.")


def isValidTimestamp(value):
    """An ISO-8601 timestamp WITH a timezone. A time with no zone ("6pm"
    where?) would be silently read as UTC by the database."""
    if not isinstance(value, str):
        return False
    try:
        return datetime.fromisoformat(value).tzinfo is not None
    except ValueError:
        return False


def cleanText(fields, name, maxLength):
    value = fields[name]
    if not isinstance(value, str):
        raise BadRequest(f"{name} must be a string.")
    if len(value) > maxLength:
        raise BadRequest(f"{name} must be {maxLength} characters or fewer.")
    return value


def cleanFields(fields, requireAll):
    """Validate the client's fields and return a cleaned copy.

    Only the keys the client actually sent come back, so updateEvent can
    change one field without touching the rest. createEvent fills in the
    defaults itself.
    """
    if not isinstance(fields, dict):
        raise BadRequest("Request body must be a JSON object.")

    unknown = sorted(set(fields) - EDITABLE_FIELDS)
    if unknown:
        raise BadRequest(f"Can't set: {', '.join(unknown)}.")

    cleaned = {}

    if "title" in fields or requireAll:
        title = fields.get("title")
        if not isinstance(title, str) or not title.strip():
            raise BadRequest("title is required.")
        if len(title.strip()) > MAX_TITLE_LENGTH:
            raise BadRequest(f"title must be {MAX_TITLE_LENGTH} characters or fewer.")
        cleaned["title"] = title.strip()

    if "startsAt" in fields or requireAll:
        if not isValidTimestamp(fields.get("startsAt")):
            raise BadRequest("startsAt must be an ISO-8601 timestamp with a timezone.")
        cleaned["startsAt"] = fields["startsAt"]

    if "timeZone" in fields or requireAll:
        # The zone the HOST means. The start itself is an exact moment either way;
        # the zone is saved so guests can be told "6pm in Helsinki" as well as
        # what that is where they are.
        if not isValidTimeZone(fields.get("timeZone")):
            raise BadRequest("timeZone must be a valid time zone name, like Europe/London.")
        cleaned["timeZone"] = fields["timeZone"]

    if "description" in fields:
        cleaned["description"] = cleanText(fields, "description", MAX_DESCRIPTION_LENGTH)

    if "location" in fields:
        cleaned["location"] = cleanText(fields, "location", MAX_LOCATION_LENGTH)

    if "capacity" in fields:
        capacity = fields["capacity"]
        if capacity is not None:
            # isinstance(True, int) is True in Python, so without the bool
            # check capacity=true would quietly become a one-seat event.
            if isinstance(capacity, bool) or not isinstance(capacity, int) or capacity < 1:
                raise BadRequest("capacity must be a whole number of 1 or more, or null for no limit.")
        cleaned["capacity"] = capacity

    return cleaned


def cleanGuestName(name):
    """A guest's display name, or None if they didn't send one."""
    if name is None:
        return None
    if not isinstance(name, str):
        raise BadRequest("name must be a string.")
    name = name.strip()
    if len(name) > MAX_NAME_LENGTH:
        raise BadRequest(f"name must be {MAX_NAME_LENGTH} characters or fewer.")
    return name or None


# ---------- what a caller is allowed to see of an attendee ----------


def rsvpView(attendee):
    """A guest's view of their OWN reply. No invite token, no other guests."""
    return {key: attendee[key] for key in ("id", "eventId", "email", "name", "status")}


# The host's view (the guest list and the invite response) is the whole
# attendee row, invite token included: the host needs the token to send the
# link to the guest.


# ---------- permission helpers ----------


def loadViewableEvent(actor, eventId, repo):
    """Return the event, or raise NotFound if it's missing OR hidden from actor."""
    event = repo.getEvent(eventId)
    if event is None or not canViewEvent(actor, event, repo.getInvitedUserIds(eventId)):
        raise NotFound("Event not found.")
    return event


def loadManageableEvent(actor, eventId, repo):
    """Like loadViewableEvent, but the actor must also be allowed to change it.

    The order matters: hide first, deny second. See the module docstring."""
    event = loadViewableEvent(actor, eventId, repo)
    if not canManageEvent(actor, event):
        raise PermissionDenied("Only the host can do that.")
    return event


def resettle(event, repo):
    """Re-decide who is going and who is waitlisted, and save only what changed.

    Call this after anything that could free or use a seat: a reply, a
    revoked invite, a new capacity. Promotion from the waitlist is just
    this function noticing there is room.
    """
    attendees = repo.getAttendees(event["id"])
    settled = settle(event["capacity"], attendees)  # same order as `attendees`
    changes = {new["id"]: new["status"] for old, new in zip(attendees, settled) if old["status"] != new["status"]}
    if changes:
        repo.setAttendeeStatuses(changes)
        for attendeeId, status in changes.items():
            log.info("event %s: attendee %s is now %s", event["id"], attendeeId, status)


# ---------- events ----------


def createEvent(actor, fields, repo):
    cleaned = cleanFields(fields, requireAll=True)
    requireFuture(cleaned["startsAt"])
    # The host is always the logged-in actor -- never something the client sent.
    newEvent = {"description": "", "location": "", "capacity": None, **cleaned}
    created = repo.createEvent(actor["id"], newEvent)
    log.info("event %s created by %s", created["id"], actor["id"])
    return created


def getEvent(actor, eventId, repo):
    return loadViewableEvent(actor, eventId, repo)


def describeForList(actor, event, repo):
    """One row of the events list: the event plus what it means to THIS actor.

    A host gets seat counts. A guest gets only their own status -- counts
    would leak how many other people have replied, and the guest list is
    host-only. Costs a query or two per event, which keeps the front end
    from making one extra request per row.
    """
    if canManageEvent(actor, event):
        return {**event, "role": "host", "counts": countByStatus(repo.getAttendees(event["id"]))}
    attendee = repo.getAttendeeForUser(event["id"], actor["id"])
    return {**event, "role": "guest", "myStatus": attendee["status"] if attendee else "pending"}


def listEvents(actor, repo):
    """Every event this actor hosts or was invited to. Filters, never raises.

    Loads every event and filters in Python so canViewEvent stays the single
    source of truth. Fine at this scale; a large deployment would push the
    same rule into a SQL query.
    """
    invitedEventIds = repo.getInvitedEventIds(actor["id"])
    visible = []
    for event in repo.listAllEvents():
        invitedUserIds = [actor["id"]] if event["id"] in invitedEventIds else []
        if canViewEvent(actor, event, invitedUserIds):
            visible.append(describeForList(actor, event, repo))
    return visible


def updateEvent(actor, eventId, fields, repo):
    event = loadManageableEvent(actor, eventId, repo)
    cleaned = cleanFields(fields, requireAll=False)
    if not cleaned:
        raise BadRequest("Nothing to update.")
    # Only MOVING the start has to land in the future. An event that has already
    # started can still have its title fixed, even when the edit form sends the
    # unchanged start along with it.
    if "startsAt" in cleaned and instant(cleaned["startsAt"]) != instant(event["startsAt"]):
        requireFuture(cleaned["startsAt"])
    updated = repo.updateEvent(eventId, cleaned)
    log.info("event %s updated by %s: %s", eventId, actor["id"], ", ".join(sorted(cleaned)))
    if "capacity" in cleaned:
        resettle(updated, repo)  # more seats promotes people; fewer bumps them
    return updated


def deleteEvent(actor, eventId, repo):
    loadManageableEvent(actor, eventId, repo)
    repo.deleteEvent(eventId)
    log.info("event %s deleted by %s", eventId, actor["id"])


# ---------- inviting ----------


def inviteGuest(actor, eventId, email, repo):
    """Invite an email address. One path for both kinds of guest.

    If the address belongs to a registered user, their account is linked so
    they can reply logged in. If not, they have no account (userId is None).
    EITHER WAY the invite gets its own secret token, so every guest also has
    a working link. The host gets the token back to send out.
    """
    event = loadManageableEvent(actor, eventId, repo)

    if not isinstance(email, str) or not EMAIL_PATTERN.match(email.strip()):
        raise BadRequest("A valid email is required.")
    email = email.strip().lower()

    profile = repo.getProfileByEmail(email)
    if profile is not None and profile["id"] == event["hostId"]:
        raise BadRequest("You are the host of this event.")
    if any(guest["email"] == email for guest in repo.getAttendees(eventId)):
        raise BadRequest("That email has already been invited.")

    userId = profile["id"] if profile else None
    attendee = repo.addAttendee(eventId, email, userId, secrets.token_urlsafe(32))
    log.info("event %s: attendee %s invited (%s)", eventId, attendee["id"], "registered" if userId else "link only")
    return attendee


def listAttendees(actor, eventId, repo):
    """The guest list. Host only -- an invitee can see the event, not who else is coming."""
    event = loadViewableEvent(actor, eventId, repo)
    if not canViewGuestList(actor, event):
        raise PermissionDenied("Only the host can see the guest list.")
    return repo.getAttendees(eventId)


def revokeInvite(actor, eventId, attendeeId, repo):
    """Remove a guest. If they held a seat, the next waitlisted guest gets it."""
    event = loadManageableEvent(actor, eventId, repo)
    if not any(guest["id"] == attendeeId for guest in repo.getAttendees(eventId)):
        raise NotFound("Invite not found.")  # also covers an invite from another event
    repo.removeAttendee(attendeeId)
    log.info("event %s: attendee %s's invite revoked", eventId, attendeeId)
    resettle(event, repo)


# ---------- replying ----------


def applyRsvp(event, attendee, requested, name, repo):
    """Record one guest's reply and re-decide the seats. Returns their view.

    Shared by the logged-in and the invite-link paths, so the rules can't differ.
    """
    # Only yes / no / maybe. "going" and "waitlisted" are the server's words:
    # accepting them would let a guest promote themselves off the waitlist.
    if not isinstance(requested, str) or requested not in REQUESTABLE:
        raise BadRequest("status must be one of: maybe, no, yes.")
    cleanName = cleanGuestName(name)

    fields = {}
    if intentOf(attendee["status"]) != requested:
        # A real change of mind. "yes" is stored as waitlisted and resettle()
        # grants the seat if there is one. respondedAt is the new place in
        # the queue, so switching maybe -> yes joins the BACK of the line.
        # (Repeating the same answer changes nothing and keeps your place.)
        fields["status"] = STATUS_FOR_REQUEST[requested]
        fields["respondedAt"] = utcNow()
    if cleanName is not None:
        fields["name"] = cleanName
    if fields:
        repo.updateAttendee(attendee["id"], fields)
    log.info("event %s: attendee %s replied %s", event["id"], attendee["id"], requested)

    resettle(event, repo)
    current = next(guest for guest in repo.getAttendees(event["id"]) if guest["id"] == attendee["id"])
    return rsvpView(current)


def loadMyInvite(actor, eventId, repo):
    """The event and this actor's own invite, or NotFound. Being the host, a
    stranger, or an uninvited user all look the same: you have no invite."""
    event = repo.getEvent(eventId)
    attendee = repo.getAttendeeForUser(eventId, actor["id"]) if event else None
    if event is None or attendee is None:
        raise NotFound("Event not found.")
    return event, attendee


def setRsvp(actor, eventId, requested, repo):
    """A logged-in invitee replies yes / no / maybe."""
    event, attendee = loadMyInvite(actor, eventId, repo)
    return applyRsvp(event, attendee, requested, None, repo)


def getMyRsvp(actor, eventId, repo):
    _, attendee = loadMyInvite(actor, eventId, repo)
    return rsvpView(attendee)


# ---------- the invite link (no login) ----------


def loadInviteByToken(token, repo):
    """The event and attendee behind a link, or NotFound. A bad token, a
    revoked invite and a deleted event all give the same answer."""
    attendee = repo.getAttendeeByToken(token) if isinstance(token, str) and token else None
    event = repo.getEvent(attendee["eventId"]) if attendee else None
    if attendee is None or event is None:
        raise NotFound("Invite not found.")
    return event, attendee


def getInviteByToken(token, repo):
    event, attendee = loadInviteByToken(token, repo)
    return {"event": event, "rsvp": rsvpView(attendee)}


def setRsvpByToken(token, requested, name, repo):
    """Reply through a private invite link -- no account needed."""
    event, attendee = loadInviteByToken(token, repo)
    return applyRsvp(event, attendee, requested, name, repo)
