"""An in-memory stand-in for repository.py, used only by the tests.

events.py never imports the real repository -- it is handed one. Tests hand
it this class, so the service layer can be exercised with no network and no
Supabase account.

Two habits keep it honest:
  * Every method returns COPIES of what it stores, like a real database
    would. If events.py accidentally mutated a returned dict and expected
    the change to stick, a test would catch it here.
  * The method names and parameters match repository.SupabaseRepository
    exactly. test_repository.py fails if the two ever drift apart.
"""

from datetime import datetime, timezone


def now():
    return datetime.now(timezone.utc).isoformat()


class FakeRepository:
    def __init__(self):
        self.profiles = {}  # userId -> {"id", "email"}
        self.tokens = {}  # login token -> userId
        self.events = {}  # eventId -> event dict
        self.attendees = {}  # attendeeId -> attendee dict
        self.nextEventNumber = 1
        self.nextAttendeeNumber = 1

    # ---------- test-only helper (the real database has sign-up for this) ----------

    def addProfile(self, userId, email):
        """Create a user AND a login token for them, always "token-<userId>",
        so a test can log in as anyone with "Authorization: Bearer token-alice"."""
        self.profiles[userId] = {"id": userId, "email": email}
        self.tokens[f"token-{userId}"] = userId

    # ---------- profiles and login ----------

    def getUserIdFromToken(self, token):
        return self.tokens.get(token)

    def getProfile(self, userId):
        profile = self.profiles.get(userId)
        return dict(profile) if profile else None

    def getProfileByEmail(self, email):
        for profile in self.profiles.values():
            if profile["email"] == email:
                return dict(profile)
        return None

    # ---------- events ----------

    def createEvent(self, hostId, fields):
        eventId = f"e{self.nextEventNumber}"
        self.nextEventNumber += 1
        event = {
            "id": eventId,
            "hostId": hostId,
            "title": fields["title"],
            "description": fields["description"],
            "location": fields["location"],
            "startsAt": fields["startsAt"],
            "timeZone": fields["timeZone"],
            "capacity": fields["capacity"],
            "createdAt": now(),
            "updatedAt": now(),
        }
        self.events[eventId] = event
        return dict(event)

    def getEvent(self, eventId):
        event = self.events.get(eventId)
        return dict(event) if event else None

    def listAllEvents(self):
        return [dict(event) for event in self.events.values()]

    def updateEvent(self, eventId, fields):
        self.events[eventId].update(fields)
        self.events[eventId]["updatedAt"] = now()
        return dict(self.events[eventId])

    def deleteEvent(self, eventId):
        self.events.pop(eventId, None)
        # Mirror the database's "on delete cascade" on attendees.
        self.attendees = {k: v for k, v in self.attendees.items() if v["eventId"] != eventId}

    # ---------- attendees (everyone invited, registered or not) ----------

    def addAttendee(self, eventId, email, userId, inviteToken):
        attendeeId = f"a{self.nextAttendeeNumber}"
        self.nextAttendeeNumber += 1
        attendee = {
            "id": attendeeId,
            "eventId": eventId,
            "userId": userId,
            "email": email,
            "name": None,
            "status": "pending",
            "inviteToken": inviteToken,
            "respondedAt": None,
            "createdAt": now(),
        }
        self.attendees[attendeeId] = attendee
        return dict(attendee)

    def getAttendees(self, eventId):
        return [dict(a) for a in self.attendees.values() if a["eventId"] == eventId]

    def getAttendeeByToken(self, token):
        for attendee in self.attendees.values():
            if attendee["inviteToken"] == token:
                return dict(attendee)
        return None

    def getAttendeeForUser(self, eventId, userId):
        for attendee in self.attendees.values():
            if attendee["eventId"] == eventId and attendee["userId"] == userId:
                return dict(attendee)
        return None

    def getInvitedUserIds(self, eventId):
        """The registered users invited to this event (unregistered guests have no id)."""
        return sorted(
            a["userId"] for a in self.attendees.values() if a["eventId"] == eventId and a["userId"] is not None
        )

    def getInvitedEventIds(self, userId):
        """The ids of every event this user has been invited to."""
        return {a["eventId"] for a in self.attendees.values() if a["userId"] == userId}

    def updateAttendee(self, attendeeId, fields):
        self.attendees[attendeeId].update(fields)
        return dict(self.attendees[attendeeId])

    def removeAttendee(self, attendeeId):
        self.attendees.pop(attendeeId, None)  # removing a missing invite is harmless

    def setAttendeeStatuses(self, statusByAttendeeId):
        """Write many statuses at once -- what one settle() produces."""
        for attendeeId, status in statusByAttendeeId.items():
            self.attendees[attendeeId]["status"] = status
