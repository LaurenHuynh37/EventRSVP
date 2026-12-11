"""The only file that talks to Supabase.

It does what it's told and nothing more: no permission checks live here.
events.py decides who may do what; this file just reads and writes rows.
tests/fake_repository.py has the same methods backed by plain dicts, and
tests/test_repository.py fails if the two ever stop matching.

It is also the only place that knows the database uses snake_case columns
(host_id, starts_at) -- everything it hands back is camelCase, the
convention the rest of this repo (and the JSON API) uses.

Credentials come from the .env file (found by searching upward, so the
repo-root .env that NoteShare uses works here too):
    Supabase_URL           your project URL
    Supabase_Service_Key   the service_role / secret key -- NOT the anon key.
                           It bypasses Row Level Security, so it must stay
                           on the server. Never commit it and never send it
                           to a browser.
"""

import logging
import os
import uuid
from datetime import datetime, timezone

from dotenv import load_dotenv
from supabase import AuthError, create_client

# No logging per query: a failed query raises, and app.py logs it once, with
# the traceback, as "Supabase request failed".
log = logging.getLogger(__name__)


def isUuid(value):
    """True if `value` looks like a UUID. Postgres raises an error when a
    uuid column is compared with anything else, so ids are checked first --
    a junk id can't match a real row anyway, so callers just get "nothing"."""
    try:
        uuid.UUID(str(value))
        return True
    except ValueError:
        return False


def eventFromRow(row):
    """An events-table row -> the camelCase dict the rest of the app uses."""
    return {
        "id": row["id"],
        "hostId": row["host_id"],
        "title": row["title"],
        "description": row["description"],
        "location": row["location"],
        "startsAt": row["starts_at"],
        "timeZone": row["time_zone"],  # null for events made before zones were recorded
        "capacity": row["capacity"],
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def attendeeFromRow(row):
    """An attendees-table row -> a camelCase dict."""
    return {
        "id": row["id"],
        "eventId": row["event_id"],
        "userId": row["user_id"],
        "email": row["email"],
        "name": row["name"],
        "status": row["status"],
        "inviteToken": row["invite_token"],
        "respondedAt": row["responded_at"],
        "createdAt": row["created_at"],
    }


def eventColumns(fields):
    """camelCase event fields -> snake_case columns, ready to insert or update."""
    columnNames = {
        "title": "title",
        "description": "description",
        "location": "location",
        "startsAt": "starts_at",
        "timeZone": "time_zone",
        "capacity": "capacity",
    }
    return {columnNames[name]: value for name, value in fields.items()}


def attendeeColumns(fields):
    """camelCase attendee fields -> snake_case columns."""
    columnNames = {"name": "name", "status": "status", "respondedAt": "responded_at"}
    return {columnNames[name]: value for name, value in fields.items()}


class SupabaseRepository:
    def __init__(self, client):
        self.client = client

    # ---------- profiles and login ----------

    def getUserIdFromToken(self, token):
        """The user a login token belongs to, or None if it isn't valid.

        Supabase checks the token's signature and expiry for us. Only auth
        errors mean "bad token" -- a network failure is left to raise, so an
        outage shows up as a server error instead of logging everyone out."""
        try:
            response = self.client.auth.get_user(token)
        except AuthError as error:
            log.debug("Supabase rejected a login token: %s", error)
            return None
        return response.user.id if response and response.user else None

    def getProfileByEmail(self, email):
        response = self.client.table("profiles").select("*").eq("email", email).execute()
        if not response.data:
            return None
        row = response.data[0]
        return {"id": row["id"], "email": row["email"]}

    def getProfile(self, userId):
        if not isUuid(userId):
            return None
        response = self.client.table("profiles").select("*").eq("id", userId).execute()
        if not response.data:
            return None
        row = response.data[0]
        return {"id": row["id"], "email": row["email"]}

    # ---------- events ----------

    def createEvent(self, hostId, fields):
        row = {"host_id": hostId, **eventColumns(fields)}
        response = self.client.table("events").insert(row).execute()
        return eventFromRow(response.data[0])

    def getEvent(self, eventId):
        if not isUuid(eventId):
            return None
        response = self.client.table("events").select("*").eq("id", eventId).execute()
        return eventFromRow(response.data[0]) if response.data else None

    def listAllEvents(self):
        response = self.client.table("events").select("*").order("starts_at").execute()
        return [eventFromRow(row) for row in response.data]

    def updateEvent(self, eventId, fields):
        row = {**eventColumns(fields), "updated_at": datetime.now(timezone.utc).isoformat()}
        response = self.client.table("events").update(row).eq("id", eventId).execute()
        return eventFromRow(response.data[0])

    def deleteEvent(self, eventId):
        # attendees rows go too, via "on delete cascade" in schema.sql.
        if isUuid(eventId):
            self.client.table("events").delete().eq("id", eventId).execute()

    # ---------- attendees ----------

    def addAttendee(self, eventId, email, userId, inviteToken):
        row = {"event_id": eventId, "email": email, "user_id": userId, "invite_token": inviteToken}
        response = self.client.table("attendees").insert(row).execute()
        return attendeeFromRow(response.data[0])

    def getAttendees(self, eventId):
        if not isUuid(eventId):
            return []
        response = self.client.table("attendees").select("*").eq("event_id", eventId).execute()
        return [attendeeFromRow(row) for row in response.data]

    def getAttendeeByToken(self, token):
        # Not a uuid -- it's a random url-safe string -- so there is no isUuid guard.
        response = self.client.table("attendees").select("*").eq("invite_token", token).execute()
        return attendeeFromRow(response.data[0]) if response.data else None

    def getAttendeeForUser(self, eventId, userId):
        if not isUuid(eventId) or not isUuid(userId):
            return None
        response = (
            self.client.table("attendees").select("*").eq("event_id", eventId).eq("user_id", userId).execute()
        )
        return attendeeFromRow(response.data[0]) if response.data else None

    def getInvitedUserIds(self, eventId):
        """The registered users invited to this event (unregistered guests have no id)."""
        if not isUuid(eventId):
            return []
        response = self.client.table("attendees").select("user_id").eq("event_id", eventId).execute()
        return sorted(row["user_id"] for row in response.data if row["user_id"] is not None)

    def getInvitedEventIds(self, userId):
        """The ids of every event this user has been invited to."""
        if not isUuid(userId):
            return set()
        response = self.client.table("attendees").select("event_id").eq("user_id", userId).execute()
        return {row["event_id"] for row in response.data}

    def updateAttendee(self, attendeeId, fields):
        response = self.client.table("attendees").update(attendeeColumns(fields)).eq("id", attendeeId).execute()
        return attendeeFromRow(response.data[0])

    def removeAttendee(self, attendeeId):
        if isUuid(attendeeId):
            self.client.table("attendees").delete().eq("id", attendeeId).execute()

    def setAttendeeStatuses(self, statusByAttendeeId):
        """Write many statuses at once -- what one settle() produces.

        Supabase can't update different rows to different values in one call,
        so the ids are grouped by new status: at most one request per
        distinct status (in practice going / waitlisted), however many
        guests moved."""
        idsByStatus = {}
        for attendeeId, status in statusByAttendeeId.items():
            idsByStatus.setdefault(status, []).append(attendeeId)
        for status, ids in idsByStatus.items():
            self.client.table("attendees").update({"status": status}).in_("id", ids).execute()


def makeRepository():
    """Build the real repository from the credentials in .env."""
    load_dotenv()  # searches upward from this file, so the repo-root .env is found
    url = os.environ.get("Supabase_URL")
    serviceKey = os.environ.get("Supabase_Service_Key")
    if not url or not serviceKey:
        log.critical("Supabase_URL or Supabase_Service_Key is not set; no request can reach the database")
        raise RuntimeError(
            "Add Supabase_URL and Supabase_Service_Key to the .env file "
            "(the service key, not the anon key)."
        )
    return SupabaseRepository(create_client(url, serviceKey))
