import { useNavigate } from 'react-router'
import { useApi } from '../api/apiContext'
import { EventForm } from '../components/EventForm'
import { Layout } from '../components/Layout'
import { emptyEventForm } from '../domain/eventForm'

export function NewEventPage() {
  const api = useApi()
  const navigate = useNavigate()
  return (
    <Layout>
      <h1 className="title">New event</h1>
      <EventForm
        initial={emptyEventForm()}
        submitLabel="Create event"
        busyLabel="Creating event…"
        cancelTo="/"
        onSubmit={async (fields) => {
          const created = await api.createEvent(fields)
          navigate(`/events/${created.id}`)
        }}
      />
    </Layout>
  )
}
