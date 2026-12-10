import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { ArrowLeft, Clock } from 'lucide-react'
import { api } from '../services/api'
import { useAsync } from '../hooks/useAsync'
import { useToast } from '../hooks/useToast'
import { Button } from '../components/ui/Button'
import { RecipientsField } from '../components/compose/RecipientsField'
import { SendLaterPopover } from '../components/compose/SendLaterPopover'
import { formatDateTime } from '../utils/format'

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-4 border-b border-slate-100 py-3">
      <span className="w-16 shrink-0 pt-1 text-sm text-slate-500">{label}</span>
      {children}
    </div>
  )
}

function NumberBox({ label, value, onChange, min, max }: { label: string; value: number; onChange: (n: number) => void; min: number; max?: number }) {
  return (
    <label className="flex items-center gap-2 text-sm text-slate-700">
      {label}
      <input
        type="number"
        min={min}
        max={max}
        value={Number.isNaN(value) ? '' : value}
        onChange={(e) => onChange(e.target.valueAsNumber)}
        className="w-20 rounded-md border border-slate-200 px-2 py-1 text-center outline-none focus:ring-2 focus:ring-green-500"
      />
    </label>
  )
}

export function ComposePage() {
  const navigate = useNavigate()
  const toast = useToast()
  const senders = useAsync(() => api.senders(), [])
  const config = useAsync(() => api.config(), [])

  const [chosenSenderId, setSenderId] = useState('')
  const [recipients, setRecipients] = useState<string[]>([])
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [delaySeconds, setDelaySeconds] = useState(2)
  const [hourlyLimit, setHourlyLimit] = useState(100)
  const [showSendLater, setShowSendLater] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  // Until the user picks one, use the first sender.
  const senderId = chosenSenderId || senders.data?.senders[0]?.id || ''
  const maxHourlyLimit = config.data?.maxEmailsPerHourPerSender

  const validate = (): string | null => {
    if (!senderId) return 'Choose a sender ("From")'
    if (recipients.length === 0) return 'Add at least one recipient or upload a lead list'
    if (!subject.trim()) return 'Subject is required'
    if (!body.trim()) return 'Email body is required'
    if (!Number.isInteger(delaySeconds) || delaySeconds < 0) return 'Delay must be 0 or more seconds'
    if (!Number.isInteger(hourlyLimit) || hourlyLimit < 1) return 'Hourly limit must be at least 1'
    if (maxHourlyLimit && hourlyLimit > maxHourlyLimit) return `Hourly limit cannot exceed the server maximum (${maxHourlyLimit})`
    return null
  }

  const openSendLater = () => {
    const problem = validate()
    if (problem) toast.error(problem)
    else setShowSendLater(true)
  }

  const schedule = async (startAt: Date) => {
    setSubmitting(true)
    try {
      const { campaign } = await api.createCampaign({
        senderId,
        recipients,
        subject,
        body,
        startAt: startAt.toISOString(),
        delaySeconds,
        hourlyLimit,
      })
      toast.success(
        `Scheduled ${campaign.totalEmails} email(s) from ${formatDateTime(campaign.startAt)}` +
          (campaign.hourlyLimit < hourlyLimit ? ` (hourly limit capped at ${campaign.hourlyLimit})` : ''),
      )
      navigate('/scheduled')
    } catch (err) {
      toast.error((err as Error).message)
    } finally {
      setSubmitting(false)
    }
  }

  const noSenders = senders.data && senders.data.senders.length === 0

  return (
    <div className="min-h-screen bg-white">
      <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 md:px-8">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate(-1)} aria-label="Back" className="rounded-lg p-1 hover:bg-slate-100">
            <ArrowLeft className="h-5 w-5" />
          </button>
          <h1 className="text-lg font-semibold text-slate-900">Compose New Email</h1>
        </div>
        <div className="relative flex items-center gap-2">
          <button onClick={openSendLater} aria-label="Schedule" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100">
            <Clock className="h-4 w-4" />
          </button>
          <Button variant="outline" rounded onClick={openSendLater}>
            Send Later
          </Button>
          {showSendLater && <SendLaterPopover submitting={submitting} onCancel={() => setShowSendLater(false)} onDone={schedule} />}
        </div>
      </header>

      <div className="mx-auto max-w-3xl px-4 py-4 md:px-8">
        {noSenders && (
          <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
            No senders yet. Run <code>npm run senders:create -- --ethereal 2</code> in the backend.
          </p>
        )}

        <Row label="From">
          <select
            value={senderId}
            onChange={(e) => setSenderId(e.target.value)}
            aria-label="From"
            className="rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-800 outline-none"
          >
            {senders.loading && <option>Loading senders…</option>}
            {senders.data?.senders.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} &lt;{s.email}&gt;
              </option>
            ))}
          </select>
        </Row>

        <Row label="To">
          <RecipientsField recipients={recipients} onChange={setRecipients} />
        </Row>

        <Row label="Subject">
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject"
            aria-label="Subject"
            className="flex-1 py-1 text-sm outline-none placeholder:text-slate-400"
          />
        </Row>

        <div className="flex flex-wrap gap-6 border-b border-slate-100 py-3">
          <NumberBox label="Delay between 2 emails (sec)" value={delaySeconds} onChange={setDelaySeconds} min={0} max={3600} />
          <NumberBox label="Hourly Limit" value={hourlyLimit} onChange={setHourlyLimit} min={1} max={maxHourlyLimit} />
        </div>

        <div className="mt-4 rounded-xl bg-slate-50 p-3">
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Type Your Reply..."
            aria-label="Email body"
            rows={14}
            className="w-full resize-y bg-transparent text-sm outline-none placeholder:text-slate-400"
          />
        </div>
      </div>
    </div>
  )
}
