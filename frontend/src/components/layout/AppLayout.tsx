import { Outlet } from 'react-router'
import { Sidebar } from './Sidebar'

/** Sidebar on the left (top on small screens), page content on the right. */
export function AppLayout() {
  return (
    <div className="flex min-h-screen flex-col bg-white md:flex-row">
      <Sidebar />
      <main className="min-w-0 flex-1 md:h-screen md:overflow-y-auto">
        <Outlet />
      </main>
    </div>
  )
}
