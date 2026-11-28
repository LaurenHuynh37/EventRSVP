import { describe, expect, it } from 'vitest'
import contract from '../../../contract/api-shapes.json'
import type { Status } from '../api/types'
import { REPLY_OPTIONS, replyForStatus, statusInfo } from './status'

const ALL_STATUSES: Status[] = ['pending', 'going', 'waitlisted', 'declined', 'maybe']

describe('statusInfo', () => {
  it('has plain-language wording for every status the server can send', () => {
    expect(statusInfo('going').label).toBe('Going')
    expect(statusInfo('waitlisted').label).toBe('On the waitlist')
    expect(statusInfo('maybe').label).toBe('Maybe')
    expect(statusInfo('declined').label).toBe("Can't make it")
    expect(statusInfo('pending').label).toBe('Not replied yet')
  })

  it('covers the status in the contract example too', () => {
    expect(statusInfo(contract.rsvp.status as Status).label).toBeTruthy()
  })

  it('never relies on colour alone: every status has its own icon and label', () => {
    const icons = ALL_STATUSES.map((s) => statusInfo(s).icon)
    const labels = ALL_STATUSES.map((s) => statusInfo(s).label)
    expect(new Set(icons).size).toBe(ALL_STATUSES.length)
    expect(new Set(labels).size).toBe(ALL_STATUSES.length)
  })

  it('explains the waitlist, including that nobody will email you', () => {
    const text = statusInfo('waitlisted').explanation
    expect(text).toMatch(/waitlist/i)
    expect(text).toMatch(/seat opens/i)
    expect(text).toMatch(/come back|open this/i)
  })
})

describe('replyForStatus', () => {
  it('maps a stored status back to the answer the guest gave', () => {
    expect(replyForStatus('going')).toBe('yes')
    expect(replyForStatus('waitlisted')).toBe('yes')
    expect(replyForStatus('maybe')).toBe('maybe')
    expect(replyForStatus('declined')).toBe('no')
    expect(replyForStatus('pending')).toBeNull()
  })
})

describe('REPLY_OPTIONS', () => {
  it('offers exactly the three words a guest may send, never going or waitlisted', () => {
    expect(REPLY_OPTIONS.map((o) => o.reply)).toEqual(['yes', 'maybe', 'no'])
  })

  it('labels them in a guest’s own words', () => {
    expect(REPLY_OPTIONS.map((o) => o.label)).toEqual(["I'm going", 'Maybe', "Can't make it"])
  })
})
