import { lazy, Suspense } from 'react'
import { Navigate, Outlet, Route, Routes } from 'react-router-dom'
import { DashboardLayout } from '../layouts/DashboardLayout.jsx'
import { SiteLayout } from '../layouts/SiteLayout.jsx'
import { AudienceJoin } from '../pages/AudienceJoin.jsx'
import { AuthPage } from '../pages/AuthPage.jsx'
import { Dashboard } from '../pages/Dashboard.jsx'
import { FounderPitches, PitchLobby, PracticePitchSetup } from '../pages/Pitches.jsx'
import { MyStartups, PitchDeck, StartupDetails, StartupEditor } from '../pages/Startups.jsx'
import { Landing } from '../pages/Landing.jsx'
import { StatusPage } from '../pages/StatusPage.jsx'
import { useAuth } from '../hooks/useAuth.js'

const LiveStage = lazy(() => import('../pages/LiveStage.jsx'))
const Scorecard = lazy(() => import('../pages/Scorecard.jsx'))
const AdminSharks = lazy(() => import('../pages/Admin.jsx').then((page) => ({ default: page.AdminSharks })))
const AdminCosts = lazy(() => import('../pages/Admin.jsx').then((page) => ({ default: page.AdminCosts })))
const EventDetails = lazy(() => import('../pages/Events.jsx').then((page) => ({ default: page.EventDetails })))
const EventEditor = lazy(() => import('../pages/Events.jsx').then((page) => ({ default: page.EventEditor })))
const HostEvents = lazy(() => import('../pages/Events.jsx').then((page) => ({ default: page.HostEvents })))
const PitchScheduling = lazy(() => import('../pages/Events.jsx').then((page) => ({ default: page.PitchScheduling })))

function RequireRole({ roles }) {
  const { user, status, restore } = useAuth()
  if (status === 'loading') return <p className="shell status-loading" role="status">Checking your session…</p>
  if (status === 'unavailable') {
    return (
      <StatusPage title="Session unavailable" message="We could not reach the arena server.">
        <button className="button primary" onClick={() => restore()}>Try again</button>
      </StatusPage>
    )
  }
  if (!user) return <Navigate to="/login" replace />
  return roles.includes(user.role) ? <Outlet /> : <Navigate to="/unauthorized" replace />
}

export function AppRoutes() {
  return (
    <Suspense fallback={<p className="shell status-loading" role="status">Loading arena page…</p>}>
      <Routes>
        <Route element={<SiteLayout />}>
          <Route index element={<Landing />} />
          <Route path="login" element={<AuthPage key="login" action="login" />} />
          <Route path="register" element={<AuthPage key="register" action="register" />} />
          <Route path="join" element={<AudienceJoin />} />
          <Route path="join/pitches/:pitchId" element={<PitchLobby audience />} />
          <Route path="join/pitches/:pitchId/stage" element={<LiveStage audience />} />
          <Route path="unauthorized" element={<StatusPage title="Access denied" message="Your account role does not have access to this page." />} />
          <Route element={<RequireRole roles={['founder']} />}>
            <Route element={<DashboardLayout />}>
              <Route path="dashboard/founder" element={<Dashboard role="founder" />} />
              <Route path="startups" element={<MyStartups />} />
              <Route path="startups/new" element={<StartupEditor key="create" />} />
              <Route path="startups/:startupId" element={<StartupDetails />} />
              <Route path="startups/:startupId/edit" element={<StartupEditor key="edit" />} />
              <Route path="startups/:startupId/deck" element={<PitchDeck />} />
              <Route path="startups/:startupId/review" element={<StartupEditor key="review" mode="review" />} />
              <Route path="pitches" element={<FounderPitches />} />
              <Route path="pitches/practice" element={<PracticePitchSetup />} />
            </Route>
          </Route>
          <Route element={<RequireRole roles={['host']} />}>
            <Route element={<DashboardLayout />}>
              <Route path="dashboard/host" element={<Dashboard role="host" />} />
              <Route path="events" element={<HostEvents />} />
              <Route path="events/new" element={<EventEditor />} />
              <Route path="events/:eventId" element={<EventDetails />} />
              <Route path="events/:eventId/edit" element={<EventEditor />} />
              <Route path="events/:eventId/schedule" element={<PitchScheduling />} />
              <Route path="events/:eventId/schedule/:pitchId" element={<PitchScheduling />} />
            </Route>
          </Route>
          <Route element={<RequireRole roles={['founder', 'host']} />}>
            <Route element={<DashboardLayout />}>
              <Route path="pitches/:pitchId" element={<PitchLobby />} />
              <Route path="pitches/:pitchId/scorecard" element={<Scorecard />} />
            </Route>
            <Route path="pitches/:pitchId/stage" element={<LiveStage />} />
          </Route>
          <Route element={<RequireRole roles={['admin']} />}>
            <Route element={<DashboardLayout />}>
              <Route path="dashboard/admin" element={<Dashboard role="admin" />} />
              <Route path="admin/sharks" element={<AdminSharks />} />
              <Route path="admin/costs" element={<AdminCosts />} />
            </Route>
          </Route>
          <Route path="*" element={<StatusPage title="Page not found" message="This arena page may have moved or been removed." />} />
        </Route>
      </Routes>
    </Suspense>
  )
}

