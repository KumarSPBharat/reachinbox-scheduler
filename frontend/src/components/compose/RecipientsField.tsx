import { useRef, useState, type KeyboardEvent } from 'react'
import { Upload, X } from 'lucide-react'
import { isValidEmail, parseLeads } from '../../utils/leads'
import { useToast } from '../../hooks/useToast'

interface Props {
  recipients: string[]
  onChange: (recipients: string[]) => void
}

const VISIBLE_CHIPS = 3

/** "To" row: type addresses, or upload a CSV/TXT lead list. Shows the first chips + "+N". */
export function RecipientsField({ recipients, onChange }: Props) {
  const toast = useToast()
  const [draft, setDraft] = useState('')
  const [expanded, setExpanded] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const addDraft = () => {
    const values = draft.split(/[\s,;]+/).filter(Boolean)
    const valid = values.filter(isValidEmail).map((v) => v.toLowerCase())
    if (values.length > valid.length) toast.error(`${values.length - valid.length} invalid address(es) ignored`)
    if (valid.length) onChange([...new Set([...recipients, ...valid])])
    setDraft('')
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault()
      addDraft()
    } else if (e.key === 'Backspace' && !draft && recipients.length) {
      onChange(recipients.slice(0, -1))
    }
  }

  const onFile = async (file: File | undefined) => {
    if (!file) return
    const { emails, duplicates } = parseLeads(await file.text())
    if (emails.length === 0) {
      toast.error(`No email addresses found in ${file.name}`)
      return
    }
    const merged = [...new Set([...recipients, ...emails])]
    onChange(merged)
    toast.success(
      `${emails.length} valid email address(es) detected in ${file.name}` + (duplicates ? ` (${duplicates} duplicates removed)` : ''),
    )
    if (fileInput.current) fileInput.current.value = ''
  }

  const visible = expanded ? recipients : recipients.slice(0, VISIBLE_CHIPS)
  const hidden = recipients.length - visible.length

  return (
    <div className="flex flex-1 flex-col gap-1">
      <div className="flex flex-wrap items-center gap-1.5">
        {visible.map((email) => (
          <span key={email} className="inline-flex items-center gap-1 rounded-full border border-green-300 bg-green-50 px-2 py-0.5 text-xs text-slate-700">
            {email}
            <button type="button" aria-label={`Remove ${email}`} onClick={() => onChange(recipients.filter((r) => r !== email))}>
              <X className="h-3 w-3 text-slate-400 hover:text-slate-700" />
            </button>
          </span>
        ))}
        {hidden > 0 && (
          <button type="button" onClick={() => setExpanded(true)} className="rounded-full border border-green-300 px-2 py-0.5 text-xs text-green-700">
            +{hidden}
          </button>
        )}
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => draft && addDraft()}
          placeholder={recipients.length ? '' : 'recipient@example.com'}
          aria-label="Recipient email"
          className="min-w-40 flex-1 bg-transparent py-1 text-sm outline-none placeholder:text-slate-400"
        />
        <button type="button" onClick={() => fileInput.current?.click()} className="ml-auto inline-flex items-center gap-1 text-sm font-medium text-green-700 hover:underline">
          <Upload className="h-4 w-4" /> Upload List
        </button>
        <input ref={fileInput} type="file" accept=".csv,.txt,text/csv,text/plain" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
      </div>
      {recipients.length > 0 && (
        <p className="text-xs text-slate-500">
          {recipients.length} valid email address{recipients.length === 1 ? '' : 'es'} detected{' '}
          <button type="button" onClick={() => onChange([])} className="text-red-600 hover:underline">
            Clear
          </button>
        </p>
      )}
    </div>
  )
}
