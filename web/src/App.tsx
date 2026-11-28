import { Route, Routes } from 'react-router'
import { RequireAuth } from './auth/session'
import { EventPage } from './pages/EventPage'
import { EventsPage } from './pages/EventsPage'
import { GuestInvitePage } from './pages/GuestInvitePage'
import { LoginPage } from './pages/LoginPage'
import { NewEventPage } from './pages/NewEventPage'
import { NotFoundPage } from './pages/NotFoundPage'

// Every page in the app. The router itself is supplied by main.tsx (or by tests).
export function AppRoutes() {
  return (
    <Routes>
      <Route path="/invite/:token" element={<GuestInvitePage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/" element={<RequireAuth><EventsPage /></RequireAuth>} />
      <Route path="/events/:id" element={<RequireAuth><EventPage /></RequireAuth>} />
      <Route path="/events/new" element={<RequireAuth><NewEventPage /></RequireAuth>} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}
