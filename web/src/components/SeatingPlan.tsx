import { seatingLayout } from '../domain/seating'
import type { Counts } from '../api/types'

const QUEUE_SHOWN = 8

// The one illustration in the app: capacity as a table with a chair per seat.
// Filled chair = going, outlined = open, numbered chips = the waitlist in order.
// The drawing is decoration; the sentence under it carries every fact.
export function SeatingPlan({ capacity, counts }: { capacity: number | null; counts: Counts }) {
  const layout = seatingLayout(capacity, counts)
  const queue = layout.queue.slice(0, QUEUE_SHOWN).map(String)
  if (layout.queue.length > QUEUE_SHOWN) queue.push(`+${layout.queue.length - QUEUE_SHOWN}`)

  return (
    <figure className="seating" data-kind={layout.kind}>
      {layout.kind === 'table' && (
        <svg viewBox="0 0 220 220" role="presentation" aria-hidden="true" className="seating__drawing">
          <circle cx="110" cy="110" r="46" className="seating__table" />
          {layout.seats.map((seat, i) => {
            const angle = (i / layout.seats.length) * Math.PI * 2 - Math.PI / 2
            return (
              <circle
                key={i}
                data-seat={seat}
                className={`seating__chair seating__chair--${seat}`}
                cx={110 + Math.cos(angle) * 80}
                cy={110 + Math.sin(angle) * 80}
                r="14"
              />
            )
          })}
        </svg>
      )}

      {layout.kind === 'rows' && (
        <svg
          viewBox={`0 0 ${Math.min(layout.seats.length, 10) * 22} ${Math.ceil(layout.seats.length / 10) * 22}`}
          role="presentation"
          aria-hidden="true"
          className="seating__drawing seating__drawing--rows"
        >
          {layout.seats.map((seat, i) => (
            <rect
              key={i}
              data-seat={seat}
              className={`seating__chair seating__chair--${seat}`}
              x={(i % 10) * 22 + 2}
              y={Math.floor(i / 10) * 22 + 2}
              width="16"
              height="16"
              rx="4"
            />
          ))}
        </svg>
      )}

      {layout.kind === 'open' && (
        <svg viewBox="0 0 220 220" role="presentation" aria-hidden="true" className="seating__drawing">
          <circle cx="110" cy="110" r="46" className="seating__table" />
          <circle cx="110" cy="110" r="80" className="seating__ring" />
        </svg>
      )}

      {queue.length > 0 && (
        <ol className="seating__queue" aria-hidden="true">
          {queue.map((place) => (
            <li key={place} data-queue>
              {place}
            </li>
          ))}
        </ol>
      )}

      <figcaption className="seating__caption">{layout.summary}</figcaption>
    </figure>
  )
}
