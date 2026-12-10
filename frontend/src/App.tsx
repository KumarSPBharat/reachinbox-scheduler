import { useEffect } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation, useSearchParams } from 'react-router'
import { AuthProvider, useAuth } from './hooks/useAuth'
import { ToastProvider, useToast } from './hooks/useToast'
import { AppLayout } from './components/layout/AppLayout'
import { LoadingState } from './components/ui/States'
import { LoginPage } from './pages/LoginPage'
import { EmailListPage } from './pages/EmailListPage'
import { EmailDetailPage } from './pages/EmailDetailPage'
import { ComposePage } from './pages/ComposePage'

/** Only lets logged-in users through; others go to /login. */
function ProtectedRoute() {
  const { user, loading } = useAuth()
  if (loading) return <LoadingState label="Checking your session…" />
  return user ? <Outlet /> : <Navigate to="/login" replace />
}

/** Shows a toast after the Slack OAuth redirect (?slack=connected) and cleans the URL. */
function SlackResultToast() {
  const [params, setParams] = useSearchParams()
  const toast = useToast()
  const result = params.get('slack')
  useEffect(() => {
    if (!result) return
    if (result === 'connected') toast.success('Slack connected. Rate-limit alerts will be posted there.')
    else toast.error(`Slack connection failed (${result})`)
    params.delete('slack')
    setParams(params, { replace: true })
  }, [result, params, setParams, toast])
  return null
}

function HomeRedirect() {
  const location = useLocation()
  return <Navigate to={{ pathname: '/scheduled', search: location.search }} replace />
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <SlackResultToast />
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route element={<ProtectedRoute />}>
              <Route element={<AppLayout />}>
                <Route path="/scheduled" element={<EmailListPage key="scheduled" tab="scheduled" />} />
                <Route path="/sent" element={<EmailListPage key="sent" tab="sent" />} />
              </Route>
              <Route path="/compose" element={<ComposePage />} />
              <Route path="/emails/:id" element={<EmailDetailPage />} />
              <Route path="*" element={<HomeRedirect />} />
            </Route>
          </Routes>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  )
}
