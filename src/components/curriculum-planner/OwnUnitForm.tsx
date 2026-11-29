'use client'

import { useId, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'

// ─── + My own unit: the small form for one unit a teacher makes up ───
// A name, how long (½ to 4 weeks) and, if wanted, its Students will lines.
// Used by the Lesson Plans month panel and the Class plans sidebar; both save
// it with addOwnUnit (the class's My units book). Esc or Cancel closes it.
// `ko`: Class plans is bilingual; Lesson Plans passes false.

export interface OwnUnitDraft { name: string; weeks: number; lines: string[] }

const WEEKS: [string, string][] = [['0.5', '½'], ['1', '1'], ['1.5', '1½'], ['2', '2'], ['3', '3'], ['4', '4']]
const field = 'px-2 py-1 rounded border bg-white text-ink'

export default function OwnUnitForm({ onAdd, onClose, ko = false, heading }: {
  /** Saves the unit; resolves to an error message, or null when it was added (the form then closes). */
  onAdd: (d: OwnUnitDraft) => Promise<string | null>
  onClose: () => void
  ko?: boolean
  /** A line above the fields, such as where the unit goes. */
  heading?: string
}) {
  const [name, setName] = useState('')
  const [weeks, setWeeks] = useState('1')
  const [lines, setLines] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [nameErr, setNameErr] = useState(false)   // no name yet: said under the name box
  const nameBox = useRef<HTMLInputElement>(null)
  const ids = useId()

  const submit = async () => {
    if (busy) return
    if (!name.trim()) { setNameErr(true); setErr(null); nameBox.current?.focus(); return }
    setBusy(true); setErr(null); setNameErr(false)
    try {
      const e = await onAdd({ name: name.trim(), weeks: Number(weeks) || 1, lines: lines.split(/\r?\n/).map(l => l.trim()).filter(Boolean) })
      if (e) setErr(e); else onClose()
    } catch {
      setErr(ko ? '단원을 추가하지 못했습니다' : 'Could not add the unit')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={e => { e.preventDefault(); void submit() }} onKeyDown={e => { if (e.key === 'Escape' && !busy) { e.preventDefault(); e.stopPropagation(); onClose() } }}
      className="flex flex-col gap-1.5 text-[length:calc(11.5px*var(--ts))] text-ink-2">
      {heading && <p className="m-0 font-semibold text-ink-2">{heading}</p>}
      <div className="flex flex-col gap-0.5">
        <label htmlFor={`${ids}-name`}>{ko ? '단원 이름' : 'Unit name'}</label>
        <input id={`${ids}-name`} ref={nameBox} value={name} onChange={e => { setName(e.target.value); if (nameErr && e.target.value.trim()) setNameErr(false) }} disabled={busy} autoFocus
          aria-invalid={nameErr || undefined} aria-describedby={nameErr ? `${ids}-name-err` : undefined}
          className={`${field} ${nameErr ? 'border-warn' : 'border-border'}`} />
        {nameErr && <span id={`${ids}-name-err`} role="alert" className="text-warn">{ko ? '단원 이름을 적어 주세요' : 'Give the unit a name'}</span>}
      </div>
      <label className="flex flex-col gap-0.5">{ko ? '기간' : 'How long'}
        <select value={weeks} onChange={e => setWeeks(e.target.value)} disabled={busy} className={`${field} border-border`}>
          {WEEKS.map(([v, l]) => <option key={v} value={v}>{ko ? `${l}주` : `${l} ${v === '1' || v === '0.5' ? 'week' : 'weeks'}`}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-0.5">{ko ? 'Students will… (선택, 한 줄에 하나)' : 'Students will… (optional, one per line)'}
        <textarea value={lines} onChange={e => setLines(e.target.value)} disabled={busy} rows={3} className={`${field} border-border`} />
      </label>
      {err && <div role="alert" className="text-warn">{err}</div>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="px-2.5 py-1 rounded bg-accent text-white font-semibold hover:bg-accent-hover disabled:opacity-50 inline-flex items-center gap-1.5">
          {busy && <Loader2 size={12} className="animate-spin" aria-hidden />}{busy ? (ko ? '추가 중…' : 'Adding…') : (ko ? '추가' : 'Add')}
        </button>
        <button type="button" onClick={onClose} disabled={busy} className="px-2.5 py-1 rounded border border-border text-ink-2 hover:bg-paper-2 hover:text-ink disabled:opacity-50">{ko ? '취소' : 'Cancel'}</button>
      </div>
    </form>
  )
}
