// Example data, built from contract/api-shapes.json -- the same file a
// backend test pins to the real responses. If the server's shapes change,
// that test fails, this file changes with it, and TypeScript flags every
// screen that no longer fits.

import contract from '../../../contract/api-shapes.json'
import type { Counts, EventRow, Guest, GuestEventListItem, HostEventListItem, InviteLink, Rsvp } from '../api/types'

export const eventRow = (over: Partial<EventRow> = {}): EventRow => ({ ...(contract.event as EventRow), ...over })

export const counts = (over: Partial<Counts> = {}): Counts => ({ ...contract.hostListItem.counts, ...over })

export const hostItem = (over: Partial<HostEventListItem> = {}): HostEventListItem => ({
  ...(contract.hostListItem as HostEventListItem),
  ...over,
})

export const guestItem = (over: Partial<GuestEventListItem> = {}): GuestEventListItem => ({
  ...(contract.guestListItem as GuestEventListItem),
  ...over,
})

export const guest = (over: Partial<Guest> = {}): Guest => ({ ...(contract.guest as Guest), ...over })

export const rsvp = (over: Partial<Rsvp> = {}): Rsvp => ({ ...(contract.rsvp as Rsvp), ...over })

export const inviteLink = (over: Partial<InviteLink> = {}): InviteLink => ({
  event: eventRow(),
  rsvp: rsvp({ status: 'pending', name: null }),
  ...over,
})

export const HOST_ID = contract.event.hostId
