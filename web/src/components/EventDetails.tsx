import type { EventRow } from '../api/types'
import { describeEventTime } from '../domain/dates'

// The facts about an event, as a guest or host reads them.
export function EventDetails({ event }: { event: EventRow }) {
  // The host's time and place first, then what that is where the reader is.
  const { primary, yours } = describeEventTime(event.startsAt, event.timeZone)
  return (
    <div className="event-summary">
      <h1 className="title">{event.title}</h1>
      <p className="event-summary__when">
        <time dateTime={event.startsAt}>{primary}</time>
      </p>
      {yours && <p className="event-summary__yours">{yours}</p>}
      {event.location && <p className="event-summary__where">{event.location}</p>}
      {event.description && <p className="event-summary__about">{event.description}</p>}
    </div>
  )
}
