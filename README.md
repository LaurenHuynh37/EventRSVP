# EventRSVP

A backend for RSVPs. A host creates an event and invites people by email;
each guest replies **yes**, **no** or **maybe**. An event can have a capacity:
once the seats are full, further yeses join a waitlist, and when someone drops
out the earliest waitlisted guest is promoted automatically. There is no front
end yet -- this is the JSON API one will call.

It is built like NoteShare (a sibling project): `permissions.py` and `rsvp.py` are
pure functions with no database and no Flask, `events.py` enforces them,
`repository.py` is the only file that talks to Supabase, and `app.py` is a
thin Flask layer on top.

```
app.py            HTTP routes, JSON in/out, status codes
  auth.py           "Bearer <token>"  ->  the logged-in actor
  events.py         the actual operations; checks permissions first
    permissions.py    canViewEvent / canManageEvent / canViewGuestList
    rsvp.py           the capacity + waitlist rule (pure)
    repository.py     the ONLY file that imports Supabase
```

## Two kinds of guest

Every invite gets its own secret token, so both kinds of guest work the same way:

| Guest | Replies how |
|---|---|
| Has an account (their email is registered) | logged in: `PUT /api/events/<id>/rsvp` |
| Has no account | through their private link: `PUT /api/invites/<token>/rsvp`, no login |

A registered guest can use their link too. The host gets the token back when
inviting and is responsible for sending it (this API sends no email).

## Requested status vs. stored status

A guest **requests** `yes` / `no` / `maybe`. The server **decides** what is stored:

| Guest requests | Stored | Takes a seat? |
|---|---|---|
| *(nothing yet)* | `pending` | no |
| `yes` | `going` or `waitlisted` -- the server decides | `going` only |
| `no` | `declined` | no |
| `maybe` | `maybe` | no |

Sending `"going"` or `"waitlisted"` yourself is a `400`: those are the
server's words. Otherwise a guest could promote themselves off the waitlist.

### How seats are handed out

`rsvp.settle()` recomputes every yes-guest's seat from scratch, first come
first served by when they replied. Promotion isn't special code -- it is what
happens when `settle` runs again after anything that frees a seat.

```
capacity = 2
alice yes  -> going
bob   yes  -> going
carol yes  -> waitlisted   (full -- still a 200, not an error)
bob   no   -> carol is promoted to going
```

- Repeating the same answer keeps your place in the queue.
- Switching `maybe` -> `yes` joins the **back** of the queue.
- Raising the capacity promotes people; lowering it moves the latest guests back to the waitlist.
- No capacity means unlimited.

## Who can do what

| | Sees the event | Changes it / invites | Sees the guest list | Replies |
|---|---|---|---|---|
| Host | yes | yes | yes | no (they aren't a guest) |
| Invited guest | yes | no | **no** | yes |
| Anyone else | no | no | no | no |

### 404 versus 403

| You ... | You get |
|---|---|
| can't see the event, or it doesn't exist | `404 NOT_FOUND` |
| can see it but aren't allowed to do that | `403 PERMISSION_DENIED` |

A hidden event deliberately looks *identical* to a missing one, so nobody can
work out which ids are real. A bad, revoked or deleted invite link is the same
flat `404`.

## Setup

```
pip3 install -r requirements.txt
```

Credentials live in a `.env` file (already git-ignored). It is found by
searching upward from `app.py`, so put it next to `app.py`:

```
Supabase_URL=https://<your-project>.supabase.co
Supabase_Service_Key=<your service_role / secret key>
```

**Use the service key, not the anon key.** The anon key is public by design
and is blocked from these tables. The service key bypasses Row Level
Security, so it must only ever live in `.env` on the server -- never commit
it, never send it to a browser.

### Create the tables

(Already have the tables from an earlier version? Add the new column instead:
`alter table events add column if not exists time_zone text;`)

Open your Supabase project, go to **SQL Editor**, paste in all of
`schema.sql`, and run it. It creates `events` and `attendees`, plus `profiles`
and the signup trigger if they don't exist yet (it is safe to run in a project
that already has NoteShare's tables), and switches Row Level Security on.

## Run the tests

```
pytest
```

The tests need no network and no `.env`: `tests/fake_repository.py` is an
in-memory stand-in for the database, and `tests/test_repository.py` fails if it
ever stops matching the real `repository.py`.

## Run the API

```
python3 app.py        # http://127.0.0.1:5002
```

| Method | Path | Who | Result |
|---|---|---|---|
| POST | `/api/events` | any user | create an event (`201`) |
| GET | `/api/events` | any user | events you host or are invited to, each with a `role` (see below) |
| GET | `/api/events/<id>` | host or invitee | one event |
| PATCH | `/api/events/<id>` | host | update (re-seats guests if `capacity` changed) |
| DELETE | `/api/events/<id>` | host | delete, invites go with it (`204`) |
| POST | `/api/events/<id>/invites` | host | invite `{"email": "..."}` (`201`, includes `inviteToken`) |
| GET | `/api/events/<id>/invites` | host | the guest list |
| DELETE | `/api/events/<id>/invites/<attendeeId>` | host | revoke; frees a seat (`204`) |
| PUT | `/api/events/<id>/rsvp` | invited user | reply `{"status": "yes"\|"no"\|"maybe"}` |
| GET | `/api/events/<id>/rsvp` | invited user | your own reply |
| GET | `/api/config` | **no login** | the Supabase URL and anon key the browser logs in with |
| GET | `/api/invites/<token>` | **no login** | the event and your reply |
| PUT | `/api/invites/<token>/rsvp` | **no login** | reply `{"status": "...", "name": "..."}` (`name` optional) |

Logged-in routes need `Authorization: Bearer <access token>`, the token Supabase
Auth returns when a user logs in. Errors always look like
`{"error": {"code": "NOT_FOUND", "message": "..."}}` with codes `UNAUTHORIZED`
(401), `BAD_REQUEST` (400), `PERMISSION_DENIED` (403), `NOT_FOUND` (404),
`METHOD_NOT_ALLOWED` (405) and `SERVER_MISCONFIGURED` (500).
Invites are revoked by `attendeeId` rather than user id, because a guest with
no account has no user id.

Every API route lives under `/api`. Everything else in the URL space belongs to
the web front end: a `GET` for a page such as `/invite/<token>` is answered with
the built single page app (`web/dist/index.html`), so refreshing a page works. An
unknown `/api/...` path is always a JSON `404`, never the app.

Each event in `GET /api/events` carries a `role`:

- `"host"` plus `counts` -- how many guests are `going`, `waitlisted`, `maybe`,
  `declined` or `pending`.
- `"guest"` plus `myStatus` -- only your own reply. A guest never gets counts,
  because they would reveal how many other people have replied.

`GET /api/config` returns `{supabaseUrl, supabaseAnonKey}`. It reads those two
settings by name and refuses (`500 SERVER_MISCONFIGURED`) if the "anon" key turns
out to be a service key, because the service key sits in the same `.env` and must
never reach a browser.

The exact shape of every response is pinned in `contract/api-shapes.json`.
`tests/test_contract.py` fails if a real response drifts from it, and the front
end builds its types and test fixtures from the same file.

An event looks like:

```json
{
  "id": "3f9a1c7e-...", "hostId": "8b2d...", "title": "Launch party",
  "description": "", "location": "HQ", "startsAt": "2026-12-01T18:00:00+00:00",
  "timeZone": "Europe/Helsinki", "capacity": 2, "createdAt": "...", "updatedAt": "..."
}
```

`startsAt` must be ISO-8601 **with a timezone** -- a bare "6pm" would otherwise
be read as UTC by the database -- and it **must be in the future**. The server
checks the exact moment, so `18:00+02:00` is correctly treated as 16:00 UTC. When
*editing*, only moving the start has to land in the future: an event that has
already started can still have its title fixed (the edit form resends the
unchanged start, which is accepted).

`timeZone` is required when creating an event and must be a real IANA name such as
`Europe/Helsinki` (offsets like `GMT+3` are refused: a name knows about daylight
saving, an offset does not). It records which place the host means; the start
itself is always an exact moment. Events created before zones were recorded have
`timeZone: null` and are shown in the viewer's own zone. `capacity` is a whole
number of 1 or more, or `null` for no limit.

## The web front end (`web/`)

A React + TypeScript app (Vite), laid out like the Wordle and Checkers front ends.
`npm run build` writes `web/dist`, and Flask serves it on the same port as the API,
so there is no CORS to configure.

| Page | Address | Who |
|---|---|---|
| Guest invite | `/invite/<token>` | anyone with the link, **no login** |
| Log in / create an account | `/login` | anyone |
| Your events | `/` | logged in |
| New event | `/events/new` | logged in |
| An event | `/events/<id>` | the host sees seats, guests and invites; an invited guest sees only the event and their own reply |

```
cd web
npm install                  # first time only
npm test                     # 300+ tests, about 4 seconds, no server needed
npm run typecheck && npm run lint
npm run build                # then open http://127.0.0.1:5002 (python3 app.py)
npm run dev                  # http://localhost:5173, proxies /api to Flask on 5002
```

How it is tested: screens never call `fetch` or Supabase. They are handed an `Api`
and an `Auth` (see `web/src/api/types.ts`, `web/src/auth/types.ts`), so tests pass in
scripted stand-ins (`web/src/test/fakes.ts`). The stand-ins hold no seat logic, because
who gets a seat is the server's job and is proven by the backend tests. Test data comes
from `contract/api-shapes.json`, the same file the backend tests check real responses
against. `web/src/styles.test.ts` reads the stylesheet and checks every text and
background colour pair for WCAG contrast in light and dark mode.

Things worth knowing:

- **Login uses Supabase directly in the browser.** The URL and anon key are fetched from
  `GET /api/config` at start-up, so the root `.env` stays the only place credentials
  live. The build contains none of them, and the server refuses to serve a key that is
  really a service key.
- **Email confirmation is on** in the Supabase project, so a new account must click an
  emailed link, and Supabase's built-in mailer allows only a few emails an hour. Sign-up
  also rejects reserved domains such as `example.com`. Existing accounts are unaffected.
- **Invite links are private.** The page sends `no-referrer` so the address (which holds
  the token) is not passed to other sites. Anyone with a link can reply for that guest.
- **Times and time zones.** The New event form asks which time zone the event is in
  (guessing from the device, and showing each zone with its offset). The time typed is
  read in that zone, so "6pm in Helsinki" means the same moment to everyone. Guests see
  the host's time and place first ("8:00 PM GMT+2 (Helsinki time)"), then their own
  ("Your time: 10:00 AM PST"), and just one line if they are in the same zone. The form
  refuses a start in the past, and explains a time that does not exist because the
  clocks skip forward. Where a time happens twice (clocks going back) the first is used.
- The Atkinson Hyperlegible font draws a slashed zero by design (it keeps 0 and O apart).

## Things worth knowing

- **The invite token is the whole credential for a link guest.** It is 256
  bits of randomness, only the host ever sees it, and it is why the
  `attendees` table must stay locked down by Row Level Security.
- **A guest's own view never includes the guest list or the token** -- only
  the host's does.
- **Inviting tells the host whether an email is registered** (`userId` is
  filled in or null). The host is the one who typed the address, so this
  reveals nothing they didn't already choose to ask about.
- **A guest who signs up *after* being invited is not linked automatically.**
  Their invite has no `userId`, so they still reply through the link. Linking
  on signup would be a small addition to the `handle_new_user` trigger.
- **`GET /api/events` loads every event and filters in Python**, so
  `canViewEvent` stays the single source of truth. Fine at this scale; a large
  deployment would push the same rule into a SQL query.
- **Saving seat changes is not transactional.** A reply and the promotion it
  causes are separate writes, and two replies at the very same instant could
  interleave. The next reply or capacity change re-settles and repairs it. A
  production version would do `settle` inside one database function.

## Not built yet

- **Sending the invite.** The API returns the token; emailing the link is for
  the front end or a later service.
- **Row Level Security policies.** RLS is on with *no* policies, so browsers
  can read and write nothing directly -- only this backend can.
- **Plus-ones and a note to the host.**
- **Password reset and email change** in the front end.
