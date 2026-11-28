// The shapes the server sends. They mirror contract/api-shapes.json, which a
// backend test pins to the real responses -- change one, change both.

export type Status = 'pending' | 'going' | 'waitlisted' | 'declined' | 'maybe'

// The only words a guest may SEND. "going" and "waitlisted" are the
// server's words: it decides who gets a seat.
export type Reply = 'yes' | 'no' | 'maybe'

export interface Counts {
  going: number
  waitlisted: number
  maybe: number
  declined: number
  pending: number
}

export interface EventRow {
  id: string
  hostId: string
  title: string
  description: string
  location: string
  startsAt: string
  // The IANA zone the host chose ("Europe/Helsinki"). null for events made before it was recorded.
  timeZone: string | null
  capacity: number | null
  createdAt: string
  updatedAt: string
}

export interface HostEventListItem extends EventRow {
  role: 'host'
  counts: Counts
}

export interface GuestEventListItem extends EventRow {
  role: 'guest'
  myStatus: Status
}

export type EventListItem = HostEventListItem | GuestEventListItem

// A row of the host's guest list. Includes the secret invite token.
export interface Guest {
  id: string
  eventId: string
  userId: string | null
  email: string
  name: string | null
  status: Status
  inviteToken: string
  respondedAt: string | null
  createdAt: string
}

// A guest's view of their OWN reply.
export interface Rsvp {
  id: string
  eventId: string
  email: string
  name: string | null
  status: Status
}

export interface InviteLink {
  event: EventRow
  rsvp: Rsvp
}

export interface EventFields {
  title: string
  startsAt: string
  timeZone: string
  description?: string
  location?: string
  capacity?: number | null
}

export interface PublicConfig {
  supabaseUrl: string
  supabaseAnonKey: string
}

// Everything a screen may ask of the server. Screens receive one of these
// (through context) instead of calling fetch, so tests can hand in a stub.
export interface Api {
  listEvents(): Promise<EventListItem[]>
  getEvent(eventId: string): Promise<EventRow>
  createEvent(fields: EventFields): Promise<EventRow>
  updateEvent(eventId: string, fields: Partial<EventFields>): Promise<EventRow>
  deleteEvent(eventId: string): Promise<void>
  listGuests(eventId: string): Promise<Guest[]>
  inviteGuest(eventId: string, email: string): Promise<Guest>
  revokeInvite(eventId: string, attendeeId: string): Promise<void>
  getMyRsvp(eventId: string): Promise<Rsvp>
  setMyRsvp(eventId: string, reply: Reply): Promise<Rsvp>
  // The invite-link calls never send a login token: the secret in the URL is the credential.
  getInvite(token: string): Promise<InviteLink>
  setInviteRsvp(token: string, reply: Reply, name?: string): Promise<Rsvp>
}
