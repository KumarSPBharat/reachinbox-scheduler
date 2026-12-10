import { useState } from 'react'
import { Button } from '../ui/Button'
import { toDateTimeLocal } from '../../utils/format'

interface Props {
  submitting: boolean
  onCancel: () => void
  onDone: (startAt: Date) => void
}

function tomorrowAt(hours?: number): Date {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  if (hours !== undefined) d.setHours(hours, 0, 0, 0)
  return d
}

const PRESETS: { label: string; date: () => Date }[] = [
  { label: 'In 1 minute', date: () => new Date(Date.now() + 60_000) },
  { label: 'Tomorrow', date: () => tomorrowAt() },
  { label: 'Tomorrow, 10:00 AM', date: () => tomorrowAt(10) },
  { label: 'Tomorrow, 11:00 AM', date: () => tomorrowAt(11) },
  { label: 'Tomorrow, 3:00 PM', date: () => tomorrowAt(15) },
]

/** "Send Later" panel from the Figma: pick a start time, then Done schedules the campaign. */
export function SendLaterPopover({ submitting, onCancel, onDone }: Props) {
  const [value, setValue] = useState(() => toDateTimeLocal(new Date(Date.now() + 60_000)))
  const [minValue] = useState(() => toDateTimeLocal(new Date()))

  const submit = () => {
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return
    onDone(date)
  }

  return (
    <div className="absolute top-full right-0 z-30 mt-2 w-72 rounded-xl border border-slate-200 bg-white p-4 shadow-xl">
      <p className="mb-3 text-sm font-semibold text-slate-900">Send Later</p>
      <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2">
        <input
          type="datetime-local"
          value={value}
          min={minValue}
          onChange={(e) => setValue(e.target.value)}
          aria-label="Pick date & time"
          className="w-full text-sm outline-none"
        />
      </label>
      <ul className="mt-3 flex flex-col">
        {PRESETS.map((p) => (
          <li key={p.label}>
            <button type="button" onClick={() => setValue(toDateTimeLocal(p.date()))} className="w-full rounded-md px-2 py-1.5 text-left text-sm text-slate-700 hover:bg-slate-50">
              {p.label}
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex justify-end gap-2">
        <Button type="button" variant="ghost" rounded onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" variant="outline" rounded loading={submitting} onClick={submit}>
          Done
        </Button>
      </div>
    </div>
  )
}
