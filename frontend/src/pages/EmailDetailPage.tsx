import { useNavigate, useParams } from 'react-router'
import { ArrowLeft, ExternalLink } from 'lucide-react'
import { api } from '../services/api'
import { useAsync } from '../hooks/useAsync'
import { Avatar } from '../components/ui/Avatar'
import { StatusBadge } from '../components/ui/StatusBadge'
import { ErrorState, LoadingState } from '../components/ui/States'
import { formatDateTime } from '../utils/format'

export function EmailDetailPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { data, loading, error, reload } = useAsync(() => api.email(id), [id], 5000)
  const email = data?.email

  return (
    <div className="mx-auto max-w-4xl p-4 md:p-8">
      <div className="mb-6 flex items-center gap-3">
        <button onClick={() => navigate(-1)} aria-label="Back" className="rounded-lg p-1 hover:bg-slate-100">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <h1 className="truncate text-lg font-semibold text-slate-900">{email?.subject ?? 'Email'}</h1>
      </div>

      {loading ? (
        <LoadingState />
      ) : error || !email ? (
        <ErrorState message={error ?? 'Email not found'} onRetry={reload} />
      ) : (
        <article className="flex flex-col gap-5">
          <div className="flex flex-wrap items-start gap-3">
            <Avatar name={email.sender.name} size={40} />
            <div className="min-w-0 flex-1">
              <p className="text-sm">
                <span className="font-semibold text-slate-900">{email.sender.name}</span>{' '}
                <span className="text-slate-500">&lt;{email.sender.email}&gt;</span>
              </p>
              <p className="text-xs text-slate-500">to {email.toEmail}</p>
            </div>
            <div className="flex flex-col items-end gap-1 text-xs text-slate-500">
              <StatusBadge email={email} />
              <span>
                {email.sentAt ? `Sent ${formatDateTime(email.sentAt)}` : `Scheduled for ${formatDateTime(email.scheduledAt)}`}
              </span>
            </div>
          </div>

          {email.status === 'FAILED' && email.lastError && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Failed{email.attempts > 0 ? ` after ${email.attempts} attempt(s)` : ''}: {email.lastError}</p>
          )}

          <div className="text-sm leading-relaxed whitespace-pre-wrap text-slate-800">{email.body}</div>

          {email.previewUrl && (
            <a href={email.previewUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-green-700 hover:underline">
              Open in Ethereal inbox <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </article>
      )}
    </div>
  )
}
