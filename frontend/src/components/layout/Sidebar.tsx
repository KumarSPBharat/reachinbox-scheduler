import { NavLink, useNavigate } from 'react-router'
import { Clock, Send } from 'lucide-react'
import { UserMenu } from './UserMenu'
import { Button } from '../ui/Button'
import { useAsync } from '../../hooks/useAsync'
import { api } from '../../services/api'

export function Sidebar() {
  const navigate = useNavigate()
  const counts = useAsync(() => api.emailCounts(), [], 5000)

  const items = [
    { to: '/scheduled', label: 'Scheduled', icon: Clock, count: counts.data?.scheduled },
    { to: '/sent', label: 'Sent', icon: Send, count: counts.data?.sent },
  ]

  return (
    <aside className="flex w-full shrink-0 flex-col gap-4 border-b border-slate-200 bg-white p-4 md:h-screen md:w-64 md:border-r md:border-b-0">
      <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">ONB</h1>
      <UserMenu />
      <Button variant="outline" rounded className="w-full" onClick={() => navigate('/compose')}>
        Compose
      </Button>
      <nav>
        <p className="mb-1 px-3 text-xs font-semibold tracking-wide text-slate-400 uppercase">Core</p>
        <ul className="flex gap-1 md:flex-col">
          {items.map(({ to, label, icon: Icon, count }) => (
            <li key={to} className="flex-1">
              <NavLink
                to={to}
                className={({ isActive }) =>
                  `flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${
                    isActive ? 'bg-green-50 font-semibold text-slate-900' : 'text-slate-600 hover:bg-slate-50'
                  }`
                }
              >
                <Icon className="h-4 w-4" />
                <span className="flex-1">{label}</span>
                <span className="text-xs text-slate-500">{count ?? ''}</span>
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </aside>
  )
}
