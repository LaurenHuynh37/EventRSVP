import { useLocation } from 'react-router'

// Shows the current address so a test can say "and it went to /events/e1".
export function LocationProbe() {
  const { pathname, search } = useLocation()
  return (
    <p hidden data-testid="location">
      {pathname + search}
    </p>
  )
}
