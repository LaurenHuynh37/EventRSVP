"""Turning "Authorization: Bearer <token>" into a logged-in actor.

Supabase Auth handles sign-up, passwords and issuing tokens; this file only
answers "who is holding this token?" -- producing the `actor` dict that
permissions.py and events.py expect:
    {"id": "u1", "email": "alice@example.com"}

An invite-link token is a different thing and is NOT handled here. Someone
holding a link is not a user, so it never becomes an actor: events.py
resolves link tokens straight to one attendee row. Keeping the two apart
means "logged in" and "holds a link" can never be confused for each other.

Like events.py, nothing here imports Supabase: the repo it is handed does
the real work, so it can be tested with tests/fake_repository.py.
"""

import logging

log = logging.getLogger(__name__)


def parseBearerToken(headerValue):
    """Pull the token out of an "Authorization" header, or None if there
    isn't a usable one."""
    if not headerValue:
        return None
    parts = headerValue.split()
    # HTTP auth scheme names are case-insensitive, hence .lower().
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    return parts[1]


def resolveActor(token, repo):
    """The actor for this token, or None if it's not a valid login.

    A valid token whose user has no profile row also returns None.
    """
    userId = repo.getUserIdFromToken(token)
    if userId is None:
        log.debug("login token rejected")  # never log the token itself
        return None
    profile = repo.getProfile(userId)
    if profile is None:
        log.warning("user %s has a valid token but no profile row", userId)
    return profile
