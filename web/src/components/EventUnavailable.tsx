import { Link } from 'react-router'
import { ApiError, describeError } from '../api/errors'

// One screen for "missing" and "not yours to see". They look identical on
// purpose: telling them apart would let anyone probe which events exist.
export function EventUnavailable() {
  return (
    <>
      <h1 className="title">We can't show this event</h1>
      <p>{describeError(new ApiError('NOT_FOUND', '', 404))}</p>
      <Link to="/" className="button">
        Back to your events
      </Link>
    </>
  )
}
