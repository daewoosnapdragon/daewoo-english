'use client'

import { useEffect, useId, useRef, useState } from 'react'
import Link from 'next/link'
import { Check, ChevronLeft, ChevronRight, Trash2 } from 'lucide-react'
import type { BookGroup, Card } from '@/lib/monthPanel'

// ─── Due in {Month}: the units the class's plan has for the month, book by book ───
// A card is dragged onto a day, or clicked and then a day clicked. Live units
// first, then the ones coming next (dashed outline, still usable), then the
// placed ones (no box, quieter text, "Placed" with a tick). Nothing here
// writes; the page does, when a unit is added or one of the teacher's own
// units (the My units book) is deleted.

export const cardKey = (c: Card) => `${c.placementId}|${c.unitId}`

export interface MonthPanelProps {
  groups: BookGroup[]
  month: string
  open: boolean
  onToggle: () => void
  picking: Card | null
  onPick: (card: Card | null) => void
  onDragStart: (card: Card) => void
  onDragEnd?: () => void
  /** Adds a unit of the teacher's own; resolves to an error message, or null when it was added. */
  onAddOwn?: (d: { name: string; weeks: number; lines: string[] }) => Promise<string | null>
  /** The books (by book id) whose cards are the teacher's own units and get a delete button. */
  ownBooks?: Set<string>
  /** Asks, then deletes one of the teacher's own units; the page shows any error. */
  onDeleteOwn?: (card: Card) => Promise<void>
  /** The year's plans are still being read. */
  loading?: boolean
  /** The year's plans could not be read. */
  failed?: boolean
  showPlaced: boolean
  onShowPlaced: (v: boolean) => void
  /** Class plans for this class and grade, where units not on the plan are added. */
  classPlansHref?: string
}

export default function MonthPanel({ groups, month, open, onToggle, picking, onPick, onDragStart, onDragEnd, onAddOwn, ownBooks, onDeleteOwn, loading, failed, showPlaced, onShowPlaced, classPlansHref }: MonthPanelProps) {
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [weeks, setWeeks] = useState('1')
  const [lines, setLines] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [nameErr, setNameErr] = useState(false)   // no name yet: said under the name box
  const nameBox = useRef<HTMLInputElement>(null)
  const ids = useId()
  const [deleting, setDeleting] = useState<string | null>(null)   // the card being deleted
  const remove = async (c: Card) => {
    if (!onDeleteOwn || deleting) return
    setDeleting(cardKey(c))
    try { await onDeleteOwn(c) } finally { setDeleting(null) }
  }
  const closeForm = () => { setAdding(false); setName(''); setWeeks('1'); setLines(''); setErr(null); setNameErr(false) }
  const submit = async () => {
    if (!onAddOwn || busy) return
    if (!name.trim()) { setNameErr(true); setErr(null); nameBox.current?.focus(); return }
    setBusy(true); setErr(null); setNameErr(false)
    try {
      const e = await onAddOwn({ name: name.trim(), weeks: Number(weeks) || 1, lines: lines.split(/\r?\n/).map(l => l.trim()).filter(Boolean) })
      if (e) setErr(e); else closeForm()
    } catch {
      setErr('Could not add the unit')
    } finally {
      setBusy(false)
    }
  }
  const scroller = useRef<HTMLDivElement>(null)
  // Stays scrolled to the first unit still to place, each time another class, grade or month comes up.
  const firstLive = groups.flatMap(g => g.cards).find(c => c.state === 'live')
  const scrollKey = `${month}|${groups.map(g => g.book.placement_id).join(',')}|${open}`
  useEffect(() => {
    const box = scroller.current
    if (!box) return
    const el = box.querySelector<HTMLElement>('[data-first-live="1"]')
    box.scrollTop = el ? Math.max(0, el.offsetTop - box.offsetTop - 40) : 0
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollKey])

  if (!open) {
    return (
      <button onClick={onToggle} aria-expanded={false}
        className="print:hidden shrink-0 w-9 self-stretch rounded-xl border border-border bg-surface hover:bg-paper-2 flex flex-col items-center gap-2 py-3 text-ink-2 hover:text-ink">
        <ChevronRight size={16} aria-hidden />
        <span className="text-[length:calc(12px*var(--ts))] font-semibold [writing-mode:vertical-rl]">Due in {month}</span>
      </button>
    )
  }

  return (
    <aside className="print:hidden shrink-0 w-[250px] self-start sticky top-20 rounded-xl border border-border bg-surface shadow-sm flex flex-col max-h-[calc(100vh-6rem)]">
      <div className="flex items-center gap-2 px-3 py-2.5 border-b border-border">
        <h4 className="flex-1 text-[length:calc(12px*var(--ts))] font-bold uppercase tracking-wide text-ink-2">Due in {month}</h4>
        <button onClick={onToggle} aria-expanded={true} aria-label={`Fold Due in ${month}`} className="p-1 rounded text-ink-3 hover:text-ink hover:bg-paper-2"><ChevronLeft size={15} /></button>
      </div>
      <div ref={scroller} className="flex-1 overflow-y-auto py-1">
        {loading && <div className="px-3 py-2 text-[length:calc(12px*var(--ts))] text-ink-3">Loading…</div>}
        {!loading && !failed && groups.length === 0 && <div className="px-3 py-2 text-[length:calc(12px*var(--ts))] text-ink-3">Nothing on the plan for {month}</div>}
        {!loading && groups.map(g => {
          const cards = showPlaced ? g.cards : g.cards.filter(c => c.state !== 'placed')
          const firstNext = cards.findIndex(c => c.state === 'next')
          const own = !!onDeleteOwn && !!ownBooks?.has(g.book.book_id)
          return (
            <div key={g.book.placement_id} className="border-l-4 my-1.5 pb-1" style={{ borderLeftColor: g.book.color }}>
              <div className="px-2.5 pt-1 pb-1 text-[length:calc(12.5px*var(--ts))] font-bold text-ink">{g.book.name}</div>
              {cards.map((c, i) => {
                const picked = !!picking && cardKey(picking) === cardKey(c)
                return (
                  <div key={cardKey(c)}>
                    {i === firstNext && <div className="px-2.5 pt-1.5 text-[length:calc(12px*var(--ts))] font-semibold text-ink-3">Coming next</div>}
                    <div
                      draggable
                      data-first-live={firstLive && cardKey(firstLive) === cardKey(c) ? '1' : undefined}
                      onDragStart={e => { e.dataTransfer.setData('text', cardKey(c)); e.dataTransfer.effectAllowed = 'copy'; onDragStart(c) }}
                      onDragEnd={() => onDragEnd?.()}
                      onClick={() => onPick(picked ? null : c)}
                      role="button" tabIndex={0} aria-pressed={picked}
                      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(picked ? null : c) } }}
                      title={`${c.badge ? `${c.badge} · ` : ''}${c.name}`}
                      className={`group mx-2 my-1 px-2 py-1.5 rounded-md border cursor-grab active:cursor-grabbing select-none transition-colors ${
                        picked ? 'border-accent ring-2 ring-accent/50 bg-white'
                          // Live: a raised card. Coming next: dashed outline, no fill. Placed: no box at all, a tick below.
                          : c.state === 'next' ? 'border-dashed border-rule-2 bg-transparent hover:border-ink-3'
                          : c.state === 'placed' ? 'border-transparent bg-transparent hover:border-rule'
                          : 'border-border bg-white hover:border-rule-2'
                      }`}>
                      <div className="flex items-baseline gap-2">
                        {c.badge && <span className="shrink-0 text-[length:calc(11px*var(--ts))] text-ink-3 min-w-[40px]">{c.badge}</span>}
                        <span className={`flex-1 min-w-0 text-[length:calc(12px*var(--ts))] leading-snug ${c.state === 'live' || picked ? 'text-ink' : c.state === 'next' ? 'text-ink-2' : 'text-ink-3'}`}>{c.name}</span>
                        {own && (
                          <button type="button" draggable={false} aria-label={`Delete ${c.name}`} title={`Delete ${c.name}`} disabled={!!deleting}
                            onPointerDown={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()}
                            onKeyDown={e => e.stopPropagation()}
                            onClick={e => { e.stopPropagation(); void remove(c) }}
                            className={`shrink-0 self-center w-6 h-6 -my-1 -mr-1 inline-flex items-center justify-center rounded text-ink-3 hover:text-ink hover:bg-paper-2 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 disabled:cursor-wait ${deleting === cardKey(c) ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
                            <Trash2 size={12} aria-hidden />
                          </button>
                        )}
                      </div>
                      {(c.n > 0 || c.state === 'placed') && (
                        <div className="flex items-center gap-2 text-[length:calc(11px*var(--ts))] whitespace-nowrap text-ink-3">
                          {c.state === 'placed' && <span className="inline-flex items-center gap-0.5 font-semibold text-good"><Check size={11} strokeWidth={2.5} aria-hidden />Placed</span>}
                          {c.n > 0 && <span className="ml-auto">Planned on {c.n} {c.n === 1 ? 'day' : 'days'}</span>}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
              {g.notOnPlan > 0 && (
                <div className="px-2.5 pt-1 text-[length:calc(12px*var(--ts))] text-ink-3 leading-snug">
                  + {g.notOnPlan} more not on the plan ·{' '}
                  {classPlansHref
                    ? <Link href={classPlansHref} className="font-semibold text-accent underline underline-offset-2 hover:text-accent-hover">add them on Class plans</Link>
                    : 'add them on Class plans'}
                </div>
              )}
            </div>
          )
        })}
      </div>
      {onAddOwn && (
        <div className="px-3 py-2 border-t border-border">
          {!adding ? (
            <button onClick={() => setAdding(true)} className="text-[length:calc(11.5px*var(--ts))] font-semibold text-ink-2 hover:text-ink">+ My own unit</button>
          ) : (
            <form onSubmit={e => { e.preventDefault(); submit() }} onKeyDown={e => { if (e.key === 'Escape' && !busy) { e.preventDefault(); e.stopPropagation(); closeForm() } }} className="flex flex-col gap-1.5 text-[length:calc(11.5px*var(--ts))] text-ink-2">
              <div className="flex flex-col gap-0.5">
                <label htmlFor={`${ids}-name`}>Unit name</label>
                <input id={`${ids}-name`} ref={nameBox} value={name} onChange={e => { setName(e.target.value); if (nameErr && e.target.value.trim()) setNameErr(false) }} disabled={busy} autoFocus
                  aria-invalid={nameErr || undefined} aria-describedby={nameErr ? `${ids}-name-err` : undefined}
                  className={`px-2 py-1 rounded border bg-white text-ink ${nameErr ? 'border-warn' : 'border-border'}`} />
                {nameErr && <span id={`${ids}-name-err`} role="alert" className="text-warn">Give the unit a name</span>}
              </div>
              <label className="flex flex-col gap-0.5">How long
                <select value={weeks} onChange={e => setWeeks(e.target.value)} disabled={busy} className="px-2 py-1 rounded border border-border bg-white text-ink">
                  {[['0.5', '½'], ['1', '1'], ['1.5', '1½'], ['2', '2'], ['3', '3'], ['4', '4']].map(([v, l]) => <option key={v} value={v}>{l} {v === '1' || v === '0.5' ? 'week' : 'weeks'}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-0.5">Students will… (optional, one per line)
                <textarea value={lines} onChange={e => setLines(e.target.value)} disabled={busy} rows={3} className="px-2 py-1 rounded border border-border bg-white text-ink" />
              </label>
              {err && <div role="alert" className="text-warn">{err}</div>}
              <div className="flex gap-2">
                <button type="submit" disabled={busy} className="px-2.5 py-1 rounded bg-accent text-white font-semibold disabled:opacity-50">{busy ? 'Adding…' : 'Add'}</button>
                <button type="button" onClick={closeForm} disabled={busy} className="px-2.5 py-1 rounded border border-border text-ink-2 hover:bg-paper-2 disabled:opacity-50">Cancel</button>
              </div>
            </form>
          )}
        </div>
      )}
      <label className="flex items-center gap-2 px-3 py-2 border-t border-border text-[length:calc(11.5px*var(--ts))] text-ink-2 cursor-pointer">
        <input type="checkbox" checked={showPlaced} onChange={e => onShowPlaced(e.target.checked)} className="rounded border-border" />
        Show placed
      </label>
    </aside>
  )
}
