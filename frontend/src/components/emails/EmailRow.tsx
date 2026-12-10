import { Link } from 'react-router'
import type { EmailListItem } from '../../types'
import { StatusBadge } from '../ui/StatusBadge'
import { formatDateTime } from '../../utils/format'

export function EmailRow({ email, showSentTime }: { email: EmailListItem; showSentTime: boolean }) {
  const preview = email.body.replace(/\s+/g, ' ').slice(0, 140)
  const finishedAt = email.sentAt ?? email.updatedAt
  return (
    <li>
      <Link
        to={`/emails/${email.id}`}
        className="flex flex-col gap-1 border-b border-slate-100 px-4 py-3 hover:bg-slate-50 sm:flex-row sm:items-center sm:gap-3"
      >
        <span className="w-48 shrink-0 truncate text-sm text-slate-500" title={email.toEmail}>
          To: {email.toEmail}
        </span>
        <StatusBadge email={email} />
        <span className="min-w-0 flex-1 truncate text-sm">
          <span className="font-semibold text-slate-900">{email.subject}</span>
          <span className="text-slate-400"> - {preview}</span>
        </span>
        {showSentTime && (
          <span className="shrink-0 text-xs text-slate-500" title={email.lastError ?? undefined}>
            {formatDateTime(finishedAt)}
          </span>
        )}
      </Link>
    </li>
  )
}
