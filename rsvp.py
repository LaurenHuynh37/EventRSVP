"""The capacity + waitlist rule. Pure: no database, no Flask, no clock.

A guest REQUESTS yes / no / maybe. The server DECIDES what is stored:

    requests   stored                           takes a seat?
    (nothing)  pending                          no
    yes        going OR waitlisted (server)     going only
    no         declined                         no
    maybe      maybe                            no

"going" and "waitlisted" are the server's words, never the client's -- that
is what stops a guest promoting themselves off the waitlist. Both mean the
guest said "yes", so intentOf() can recover the request from the stored
status and no second column is needed.

settle() recomputes every yes-guest's seat from scratch instead of patching
one row. Promotion therefore isn't separate code: after anything that could
free or use a seat (a reply, a revoked invite, a new capacity) the caller
just settles again. Timestamps come in as data (`respondedAt`), so the same
inputs always give the same answer.
"""

PENDING = "pending"
GOING = "going"
WAITLISTED = "waitlisted"
DECLINED = "declined"
MAYBE = "maybe"

# The only words a client may send.
REQUESTABLE = {"yes", "no", "maybe"}

# What each requestable word is stored as, before settle() decides seats.
# "yes" starts as waitlisted; settle() promotes it if there is room.
STATUS_FOR_REQUEST = {"yes": WAITLISTED, "no": DECLINED, "maybe": MAYBE}


def intentOf(status):
    """A stored status -> what the guest asked for: yes / no / maybe / pending."""
    if status in (GOING, WAITLISTED):
        return "yes"
    if status == DECLINED:
        return "no"
    if status == MAYBE:
        return "maybe"
    return "pending"


def countByStatus(attendees):
    """How many guests are in each stored status, zeros included, so a
    caller can always read all five keys."""
    counts = {status: 0 for status in (GOING, WAITLISTED, MAYBE, DECLINED, PENDING)}
    for attendee in attendees:
        counts[attendee["status"]] += 1
    return counts


def seatsTaken(attendees):
    """How many seats are in use. Only GOING guests count."""
    return sum(1 for attendee in attendees if attendee["status"] == GOING)


def settle(capacity, attendees):
    """Give seats to yes-guests first come, first served. Returns COPIES.

    Everyone whose intent is "yes" is ordered by when they replied (ties
    broken by id so the answer is stable). The first `capacity` are going,
    the rest waitlisted. Everyone else is returned untouched.
    `capacity=None` means unlimited. The result keeps the input's order.
    """
    settled = [dict(attendee) for attendee in attendees]
    wantingIn = [a for a in settled if intentOf(a["status"]) == "yes"]
    wantingIn.sort(key=lambda a: (a["respondedAt"] or "", a["id"]))

    for place, attendee in enumerate(wantingIn):
        hasSeat = capacity is None or place < capacity
        attendee["status"] = GOING if hasSeat else WAITLISTED
    return settled
