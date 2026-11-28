-- EventRSVP schema. Two tables of its own (events, attendees), plus the
-- profiles table and signup trigger it shares with NoteShare.
--
-- Safe to run in a Supabase project that already has NoteShare's schema:
-- profiles and the trigger are created only if missing, and NoteShare's
-- extra profiles.role column is simply ignored here.
--
-- Column names are snake_case here (Postgres convention). repository.py
-- translates to camelCase on the way out, so nothing above it sees them.

-- Mirrors auth.users so the app can look people up by email.
create table if not exists profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text not null unique,
  role        text not null default 'user' check (role in ('user', 'superAdmin')),
  created_at  timestamptz not null default now()
);

create table events (
  id          uuid primary key default gen_random_uuid(),
  host_id     uuid not null references profiles(id) on delete cascade,
  title       text not null,
  description text not null default '',
  location    text not null default '',
  starts_at   timestamptz not null,
  time_zone   text,                              -- IANA name the host chose; null on events made before it was recorded
  capacity    int check (capacity > 0),          -- null = unlimited
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- One row = "this address was invited to this event", whether or not they
-- have an account. Their reply lives here too.
create table attendees (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references events(id) on delete cascade,
  user_id       uuid references profiles(id) on delete cascade,  -- null = no account
  email         text not null,
  name          text,                            -- a link guest may supply one when replying
  -- going / waitlisted are decided by the server (rsvp.py), never by the guest.
  status        text not null default 'pending'
                check (status in ('pending', 'going', 'waitlisted', 'declined', 'maybe')),
  invite_token  text not null unique,            -- the secret in the guest's link
  responded_at  timestamptz,                     -- null until the first reply; waitlist order
  created_at    timestamptz not null default now(),
  unique (event_id, email)                       -- one address can't be invited twice
);

-- A registered user has at most one invite per event. Unregistered guests
-- all have a null user_id, which a partial index leaves out.
create unique index on attendees (event_id, user_id) where user_id is not null;
create index on events (host_id);
create index on attendees (user_id);

-- Every new auth user gets a profile, so a user can never exist without one.
-- security definer lets the trigger write to profiles even though the
-- signing-up user has no rights there; search_path is pinned so the function
-- can't be hijacked by a look-alike table in another schema.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email)
  values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- The trigger only fires for FUTURE signups. Give any existing users profiles
-- too (a no-op on a fresh project, or one NoteShare already set up).
insert into public.profiles (id, email)
select id, email from auth.users
on conflict (id) do nothing;

-- Row Level Security. Tables made by SQL start with RLS OFF, and Supabase
-- exposes every public table to anyone holding the anon key -- which is
-- public by design (it ships inside any front end). So RLS is switched on
-- immediately. With no policies, the anon and logged-in-user keys can read
-- and write NOTHING; only the backend's service key, which bypasses RLS,
-- can touch these tables. That matters most for attendees: it holds the
-- secret invite tokens.
alter table profiles enable row level security;
alter table events enable row level security;
alter table attendees enable row level security;
