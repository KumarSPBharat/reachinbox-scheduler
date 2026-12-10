import { useEffect, useRef, useState } from 'react'
import { ChevronDown, LogOut, MessageSquare, Send, Unplug } from 'lucide-react'
import { Avatar } from '../ui/Avatar'
import { useAuth } from '../../hooks/useAuth'
import { useToast } from '../../hooks/useToast'
import { useAsync } from '../../hooks/useAsync'
import { api } from '../../services/api'

/** User card at the top of the sidebar. Click it for Slack settings and Logout. */
export function UserMenu() {
  const { user, logout } = useAuth()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const slack = useAsync(() => api.slackStatus(), [])

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  if (!user) return null

  const testSlack = async () => {
    try {
      await api.slackTest()
      toast.success('Test message sent to Slack')
    } catch (err) {
      toast.error((err as Error).message)
    }
  }
  const disconnectSlack = async () => {
    await api.slackDisconnect()
    slack.reload()
    toast.info('Slack disconnected')
  }

  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 rounded-xl bg-slate-50 p-2 text-left hover:bg-slate-100">
        <Avatar name={user.name} src={user.avatarUrl} size={36} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-slate-900">{user.name}</p>
          <p className="truncate text-xs text-slate-500">{user.email}</p>
        </div>
        <ChevronDown className="h-4 w-4 text-slate-400" />
      </button>

      {open && (
        <div className="absolute top-full right-0 left-0 z-20 mt-1 rounded-xl border border-slate-200 bg-white p-1 text-sm shadow-lg">
          <div className="px-3 py-2 text-xs text-slate-500">
            <span className="flex items-center gap-1 font-medium text-slate-700">
              <MessageSquare className="h-3.5 w-3.5" /> Slack alerts
            </span>
            {slack.data?.connected
              ? `Connected: ${slack.data.integration?.channelName} (${slack.data.integration?.teamName})`
              : slack.data && !slack.data.configured
                ? 'Not configured on the server'
                : 'Not connected'}
          </div>
          {slack.data?.connected ? (
            <>
              <MenuItem icon={Send} label="Send test message" onClick={testSlack} />
              <MenuItem icon={Unplug} label="Disconnect Slack" onClick={disconnectSlack} />
            </>
          ) : (
            slack.data?.configured && (
              <MenuItem icon={MessageSquare} label="Connect Slack" onClick={() => (window.location.href = api.slackConnectUrl)} />
            )
          )}
          <div className="my-1 border-t border-slate-100" />
          <MenuItem icon={LogOut} label="Logout" onClick={() => void logout()} danger />
        </div>
      )}
    </div>
  )
}

function MenuItem({ icon: Icon, label, onClick, danger }: { icon: typeof LogOut; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button onClick={onClick} className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 hover:bg-slate-50 ${danger ? 'text-red-600' : 'text-slate-700'}`}>
      <Icon className="h-4 w-4" />
      {label}
    </button>
  )
}
