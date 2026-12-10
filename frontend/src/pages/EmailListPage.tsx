import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { RefreshCw, Search } from 'lucide-react'
import type { EmailTab } from '../types'
import { api } from '../services/api'
import { useAsync } from '../hooks/useAsync'
import { EmailRow } from '../components/emails/EmailRow'
import { EmptyState, ErrorState, LoadingState } from '../components/ui/States'
import { Button } from '../components/ui/Button'

/** The Scheduled and Sent lists (same page, different `tab`). Refreshes every 5 seconds. */
export function EmailListPage({ tab }: { tab: EmailTab }) {
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')

  // Debounce: only search 300ms after the user stops typing.
  useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])

  const { data, loading, error, reload } = useAsync(() => api.emails(tab, query), [tab, query], 5000)

  const items = data?.items ?? []
  const isSent = tab === 'sent'

  return (
    <div className="flex flex-col">
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-slate-100 bg-white px-4 py-3">
        <div className="flex flex-1 items-center gap-2 rounded-lg bg-slate-100 px-3 py-2">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search"
            aria-label={`Search ${tab} emails`}
            className="w-full bg-transparent text-sm outline-none placeholder:text-slate-400"
          />
        </div>
        <button onClick={reload} aria-label="Refresh" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100">
          <RefreshCw className="h-4 w-4" />
        </button>
      </div>

      {query && data?.searchEngine && (
        <p className="px-4 pt-2 text-xs text-slate-400">
          {items.length} result(s) via {data.searchEngine === 'elasticsearch' ? 'Elasticsearch' : 'database (Elasticsearch unavailable)'}
        </p>
      )}

      {loading ? (
        <LoadingState label={`Loading ${tab} emails…`} />
      ) : error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : items.length === 0 ? (
        query ? (
          <EmptyState title="No matching emails" description={`Nothing matches “${query}”.`} />
        ) : isSent ? (
          <EmptyState title="No sent emails yet" description="Emails appear here once they are sent (or fail)." />
        ) : (
          <EmptyState
            title="No scheduled emails"
            description="Compose a new email and schedule it to see it here."
            action={
              <Button variant="outline" rounded onClick={() => navigate('/compose')}>
                Compose New Email
              </Button>
            }
          />
        )
      ) : (
        <ul>
          {items.map((email) => (
            <EmailRow key={email.id} email={email} showSentTime={isSent} />
          ))}
        </ul>
      )}
    </div>
  )
}
