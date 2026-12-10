import { Clock } from 'lucide-react'
import type { EmailListItem } from '../../types'
import { formatChipTime } from '../../utils/format'

/** The small chip next to each email: scheduled time (orange), Sending, Sent (grey) or Failed (red). */
export function StatusBadge({ email }: { email: Pick<EmailListItem, 'status' | 'scheduledAt'> }) {
  const base = 'inline-flex w-fit shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium'
  switch (email.status) {
    case 'SCHEDULED':
      return (
        <span className={`${base} bg-orange-100 text-orange-700`}>
          <Clock className="h-3 w-3" />
          {formatChipTime(email.scheduledAt)}
        </span>
      )
    case 'SENDING':
      return <span className={`${base} bg-blue-100 text-blue-700`}>Sending…</span>
    case 'SENT':
      return <span className={`${base} bg-slate-100 text-slate-600`}>Sent</span>
    case 'FAILED':
      return <span className={`${base} bg-red-100 text-red-700`}>Failed</span>
  }
}
