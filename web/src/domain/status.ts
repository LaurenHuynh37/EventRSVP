// What each status the server can send means to a person, in plain words.
// Colour alone never carries meaning: every status also has its own icon
// and its own label.

import type { Reply, Status } from '../api/types'

export type IconName = 'check' | 'clock' | 'question' | 'cross' | 'dash'

export interface StatusInfo {
  label: string
  icon: IconName
  explanation: string
}

const STATUS_INFO: Record<Status, StatusInfo> = {
  going: {
    label: 'Going',
    icon: 'check',
    explanation: 'You have a seat.',
  },
  waitlisted: {
    label: 'On the waitlist',
    icon: 'clock',
    explanation:
      "You're on the waitlist. If a seat opens up you'll move to going automatically. Come back to this page to check.",
  },
  maybe: {
    label: 'Maybe',
    icon: 'question',
    explanation: 'You said maybe. You can change your answer any time.',
  },
  declined: {
    label: "Can't make it",
    icon: 'cross',
    explanation: "You said you can't make it. Changed your mind? Pick another answer.",
  },
  pending: {
    label: 'Not replied yet',
    icon: 'dash',
    explanation: "You haven't replied yet.",
  },
}

export function statusInfo(status: Status): StatusInfo {
  return STATUS_INFO[status]
}

// The three answers a guest can give. Deliberately not "going" or
// "waitlisted": the server alone decides who gets a seat.
export const REPLY_OPTIONS: { reply: Reply; label: string }[] = [
  { reply: 'yes', label: "I'm going" },
  { reply: 'maybe', label: 'Maybe' },
  { reply: 'no', label: "Can't make it" },
]

// Which answer button to show as chosen for a stored status.
export function replyForStatus(status: Status): Reply | null {
  if (status === 'going' || status === 'waitlisted') return 'yes'
  if (status === 'maybe') return 'maybe'
  if (status === 'declined') return 'no'
  return null
}
