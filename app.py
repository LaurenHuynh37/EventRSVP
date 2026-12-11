"""Flask JSON API for EventRSVP.

Like NoteShare's app.py, this file is intentionally thin: every route works
out who is asking, hands the request to events.py, and serializes the result.
The interesting rules live elsewhere -- who may do what in permissions.py,
who gets a seat in rsvp.py -- and events.py enforces them.

Every API route lives under /api, so the rest of the URL space belongs to the
web front end (web/): pages like /invite/<token> and /events/<id> are served
the built single page app, and a refresh on any of them still works.

Two ways in:
  * Most routes need "Authorization: Bearer <token>", the access token
    Supabase Auth gave the user when they logged in.
  * The two /api/invites/<token> routes need NO login. The secret token in
    the URL is the credential, so a guest without an account can reply.
    /api/config needs none either: the browser reads it before anyone can
    log in.

Run:  python3 app.py        -> http://127.0.0.1:5002
"""

import base64
import json
import logging
import os
import time

import httpx
from dotenv import load_dotenv
from flask import Flask, g, jsonify, request
from postgrest.exceptions import APIError as PostgrestError
from supabase import AuthError
from werkzeug.exceptions import HTTPException

import auth
import events
import repository

PORT = 5002  # 5000 is macOS's AirPlay Receiver (and the older mini-projects); 5001 is NoteShare

# Logging is set up once, here; every other file just does
# logging.getLogger(__name__). Everything goes to stderr, which is what Render
# (and the terminal, locally) shows. Set LOG_LEVEL=DEBUG to see more.
#
# NEVER log: bearer tokens, invite tokens, Supabase keys, request bodies,
# guest emails or names. Ids (UUIDs) are fine.
logging.basicConfig(
    level=os.environ.get("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
log = logging.getLogger(__name__)

# Errors that mean "Supabase (or the network to it) failed", as opposed to a
# bug in our own code. AuthError here is NOT a bad login token -- repository.py
# already turns those into None -- so one reaching app.py is a real failure.
SUPABASE_ERRORS = (PostgrestError, httpx.HTTPError, AuthError)

# The built front end (cd web && npm run build) is served straight from here.
app = Flask(__name__, static_folder="web/dist", static_url_path="")


class ApiError(Exception):
    """Any error a route wants to turn directly into an HTTP response."""

    def __init__(self, code, message, status):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status


# How each of events.py's exceptions becomes an HTTP response. Keeping this
# table here (rather than inside events.py) is what lets events.py stay plain
# Python with no knowledge of HTTP at all.
EVENT_ERROR_RESPONSES = {
    events.BadRequest: ("BAD_REQUEST", 400),
    events.PermissionDenied: ("PERMISSION_DENIED", 403),
    events.NotFound: ("NOT_FOUND", 404),
}


def routeForLog():
    """The route pattern, like /api/invites/<token> -- never the real path,
    which can hold an invite token (a secret) or ids."""
    return request.url_rule.rule if request.url_rule else "<no route>"


@app.before_request
def startTimer():
    g.startedAt = time.perf_counter()


@app.after_request
def logRequest(response):
    # Only the API: the front end's static files would drown everything else.
    if isApiPath():
        elapsedMs = (time.perf_counter() - g.get("startedAt", time.perf_counter())) * 1000
        log.info("%s %s -> %s (%.0f ms)", request.method, routeForLog(), response.status_code, elapsedMs)
    return response


@app.errorhandler(ApiError)
def handleApiError(error):
    log.info("%s %s: %s %s", request.method, routeForLog(), error.code, error.message)
    return jsonify({"error": {"code": error.code, "message": error.message}}), error.status


@app.errorhandler(events.EventError)
def handleEventError(error):
    code, status = EVENT_ERROR_RESPONSES[type(error)]
    log.info("%s %s: %s %s", request.method, routeForLog(), code, error)
    return jsonify({"error": {"code": code, "message": str(error)}}), status


@app.errorhandler(Exception)
def handleUnexpectedError(error):
    """Anything nothing else caught. Logged with its full traceback, and
    always answered with our JSON, never Flask's HTML error page."""
    # 404 / 405 have their own handlers above; any other HTTP error (413,
    # 415...) is already a proper response, so let it through.
    if isinstance(error, HTTPException):
        return error
    if isinstance(error, SUPABASE_ERRORS):
        # postgrest's APIError carries Postgres's own code and message.
        log.exception(
            "Supabase request failed: %s %s (%s: %s)",
            request.method,
            routeForLog(),
            getattr(error, "code", None) or type(error).__name__,
            getattr(error, "message", None) or error,
        )
        return jsonify({"error": {"code": "DATABASE_UNAVAILABLE", "message": "The database isn't responding. Try again in a moment."}}), 503
    log.exception("Unhandled error: %s %s", request.method, routeForLog())
    return jsonify({"error": {"code": "INTERNAL_ERROR", "message": "Something went wrong on the server."}}), 500


def isApiPath():
    return request.path.startswith("/api/")


def servePage():
    """The built single page app, or instructions if it hasn't been built."""
    if not os.path.exists(os.path.join(app.static_folder, "index.html")):
        return (
            "The front end hasn't been built yet.\n\n"
            "For development, keep this server running and in a second "
            "terminal run:\n"
            "    cd web && npm run dev\n"
            "then open http://localhost:5173\n\n"
            "For production, build it once and reload this page:\n"
            "    cd web && npm run build\n",
            404,
        )
    return app.send_static_file("index.html")


@app.errorhandler(404)
def handleNotFound(error):
    # An unknown /api path is an API error and must stay JSON, never the app.
    if isApiPath():
        return jsonify({"error": {"code": "NOT_FOUND", "message": "No such API route."}}), 404
    # Any other page URL (/invite/<token>, /events/<id>, /login ...) is a
    # route inside the front end, so hand back the app and let it decide.
    if request.method in ("GET", "HEAD"):
        return servePage()
    return error


@app.errorhandler(405)
def handleMethodNotAllowed(error):
    if isApiPath():
        return jsonify({"error": {"code": "METHOD_NOT_ALLOWED", "message": "That method isn't allowed here."}}), 405
    return error


# The real database connection is built the first time a request needs it,
# not when this file is imported -- so importing app.py (as the tests do)
# doesn't need a .env file. Tests replace this function with one that
# returns a FakeRepository.
_repo = None


def getRepo():
    global _repo
    if _repo is None:
        _repo = repository.makeRepository()
    return _repo


def requireActor(repo):
    """The logged-in user making this request, or a 401."""
    token = auth.parseBearerToken(request.headers.get("Authorization"))
    actor = auth.resolveActor(token, repo) if token else None
    if actor is None:
        raise ApiError("UNAUTHORIZED", "Log in to continue.", 401)
    return actor


def bodyField(name):
    """One field of the JSON body, or None if the body is missing, isn't JSON,
    or isn't an object. events.py turns a None into a 400 with a clear message."""
    body = request.get_json(silent=True)
    return body.get(name) if isinstance(body, dict) else None


# ---------- public config for the browser ----------


def isServiceKey(value):
    """True if this looks like a Supabase service key (new "sb_secret_" style,
    or an old-style JWT whose role is service_role)."""
    if value.startswith("sb_secret_"):
        return True
    parts = value.split(".")
    if len(parts) != 3:
        return False
    try:
        payload = json.loads(base64.urlsafe_b64decode(parts[1] + "=" * (-len(parts[1]) % 4)))
    except ValueError:  # bad base64, bad utf-8 and bad json are all ValueErrors
        return False
    return isinstance(payload, dict) and payload.get("role") == "service_role"


@app.get("/api/config")
def getConfig():
    """What the browser needs to log in: the project URL and the ANON key.

    The anon key is public by design. The service key is not, and sits in the
    very same .env file -- so this reads the two settings by name (never
    "everything that starts with Supabase_") and refuses to serve a key that
    turns out to be a service key pasted in the wrong place.
    """
    load_dotenv()  # searches upward from this file, so the repo-root .env is found
    url = os.environ.get("Supabase_URL")
    anonKey = os.environ.get("Supabase_Anon_Key")
    if not url or not anonKey:
        log.error("/api/config: Supabase_URL or Supabase_Anon_Key is not set")
        raise ApiError("SERVER_MISCONFIGURED", "Add Supabase_URL and Supabase_Anon_Key to the .env file.", 500)
    if isServiceKey(anonKey):
        log.error("/api/config: Supabase_Anon_Key holds a SERVICE key; refusing to send it to the browser")
        raise ApiError(
            "SERVER_MISCONFIGURED",
            "Supabase_Anon_Key holds a service key. Put the anon (public) key there.",
            500,
        )
    return jsonify({"supabaseUrl": url, "supabaseAnonKey": anonKey})


# ---------- events (logged in) ----------


@app.post("/api/events")
def postEvent():
    repo = getRepo()
    actor = requireActor(repo)
    # No "or {}" here: a missing or non-JSON body should be a 400 from
    # events.createEvent, not silently treated as an empty event.
    return jsonify(events.createEvent(actor, request.get_json(silent=True), repo)), 201


@app.get("/api/events")
def getEvents():
    repo = getRepo()
    actor = requireActor(repo)
    return jsonify({"events": events.listEvents(actor, repo)})


@app.get("/api/events/<eventId>")
def getEvent(eventId):
    repo = getRepo()
    actor = requireActor(repo)
    return jsonify(events.getEvent(actor, eventId, repo))


@app.patch("/api/events/<eventId>")
def patchEvent(eventId):
    repo = getRepo()
    actor = requireActor(repo)
    return jsonify(events.updateEvent(actor, eventId, request.get_json(silent=True), repo))


@app.delete("/api/events/<eventId>")
def deleteEvent(eventId):
    repo = getRepo()
    actor = requireActor(repo)
    events.deleteEvent(actor, eventId, repo)
    return "", 204


# ---------- invites (host) ----------


@app.post("/api/events/<eventId>/invites")
def postInvite(eventId):
    repo = getRepo()
    actor = requireActor(repo)
    return jsonify(events.inviteGuest(actor, eventId, bodyField("email"), repo)), 201


@app.get("/api/events/<eventId>/invites")
def getInvites(eventId):
    repo = getRepo()
    actor = requireActor(repo)
    return jsonify({"invites": events.listAttendees(actor, eventId, repo)})


@app.delete("/api/events/<eventId>/invites/<attendeeId>")
def deleteInvite(eventId, attendeeId):
    repo = getRepo()
    actor = requireActor(repo)
    events.revokeInvite(actor, eventId, attendeeId, repo)
    return "", 204


# ---------- replying (logged-in invitee) ----------


@app.put("/api/events/<eventId>/rsvp")
def putRsvp(eventId):
    repo = getRepo()
    actor = requireActor(repo)
    return jsonify(events.setRsvp(actor, eventId, bodyField("status"), repo))


@app.get("/api/events/<eventId>/rsvp")
def getRsvp(eventId):
    repo = getRepo()
    actor = requireActor(repo)
    return jsonify(events.getMyRsvp(actor, eventId, repo))


# ---------- the invite link (NO login: the token in the URL is the credential) ----------


@app.get("/api/invites/<token>")
def getInvite(token):
    return jsonify(events.getInviteByToken(token, getRepo()))


@app.put("/api/invites/<token>/rsvp")
def putInviteRsvp(token):
    return jsonify(events.setRsvpByToken(token, bodyField("status"), bodyField("name"), getRepo()))


if __name__ == "__main__":
    # debug is off: this process holds the Supabase service key, and Flask's
    # debugger can run code in the browser.
    app.run(host="127.0.0.1", port=PORT, debug=False)
