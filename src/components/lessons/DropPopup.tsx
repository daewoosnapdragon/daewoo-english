'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Overlay from '@/components/ui/Overlay'
import type { Card } from '@/lib/monthPanel'

// ─── The pop-up after a unit is dropped on a day: which Students will lines go with it ───
// The unit's bank lines as checkboxes (the first ticked) and a box for the
// teacher's own line. Enter adds, Esc cancels. Beside the day on a wide screen,
// in the middle under 900px.

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const parts = (date: string) => { const [y, m, d] = date.split('-').map(Number); return { wd: WEEKDAY[new Date(y, m - 1, d).getDay()], d, month: MONTH[m - 1] } }

export interface DropPopupProps {
  card: Card
  date: string
  onAdd: (lines: string[]) => void
  onCancel: () => void
  /** The day's box on screen, to sit beside. */
  anchor?: { top: number; left: number; right: number; bottom: number } | null
  /** The book the unit is in, for the line under the title. */
  bookName?: string
}

const WIDTH = 380

export default function DropPopup({ card, date, onAdd, onCancel, anchor, bookName }: DropPopupProps) {
  const [ticked, setTicked] = useState<boolean[]>(() => card.bank.map((_, i) => i === 0))
  const [own, setOwn] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const first = useRef<HTMLInputElement>(null)
  const ownBox = useRef<HTMLTextAreaElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const [narrow, setNarrow] = useState(false)

  useEffect(() => { (first.current || ownBox.current)?.focus() }, [])
  // Beside the day: to its right when there is room, else to its left; kept on screen.
  useLayoutEffect(() => {
    const isNarrow = window.innerWidth < 900
    setNarrow(isNarrow)
    if (isNarrow || !anchor) { setPos(null); return }
    const h = box.current?.offsetHeight || 320
    const left = anchor.right + 8 + WIDTH <= window.innerWidth - 8 ? anchor.right + 8 : Math.max(8, anchor.left - 8 - WIDTH)
    const top = Math.min(Math.max(8, anchor.top), Math.max(8, window.innerHeight - h - 8))
    setPos({ top, left })
  }, [anchor])

  const lines = () => [...card.bank.filter((_, i) => ticked[i]).map(b => b.text), own.replace(/\s+/g, ' ').trim()].filter(Boolean)
  const add = () => onAdd(lines())
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel() }
    else if (e.key === 'Enter' && !e.shiftKey && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); add() }
  }
  const p = parts(date)
  const centred = narrow || !anchor

  return (
    <Overlay lockScroll={false}>
      <div className={`fixed inset-0 z-[60] ${centred ? 'bg-black/30 flex items-center justify-center p-4' : ''}`} onMouseDown={e => { if (e.target === e.currentTarget) onCancel() }}>
        <div ref={box} role="dialog" aria-modal="true" aria-label={`Add ${card.name} to ${p.wd} ${p.d}`} onKeyDown={onKey}
          className="bg-surface text-ink rounded-xl shadow-xl border border-border p-4 w-full max-w-[380px]"
          style={centred ? undefined : { position: 'fixed', width: WIDTH, top: pos?.top ?? anchor!.top, left: pos?.left ?? anchor!.right + 8, visibility: pos ? 'visible' : 'hidden' }}>
          <h3 className="text-[length:calc(15px*var(--ts))] font-semibold text-navy leading-snug">{card.badge ? `${card.badge} · ` : ''}{card.name}</h3>
          <p className="text-[length:calc(12px*var(--ts))] text-ink-3 mb-3">{bookName ? `${bookName} → ` : ''}{p.wd} {p.d} {p.month}</p>
          <p className="text-[length:calc(12px*var(--ts))] text-ink-3 mb-1">Students will…</p>
          {card.bank.length ? card.bank.map((b, i) => (
            <label key={i} className="flex items-start gap-2 py-1.5 border-t border-border/60 cursor-pointer text-[length:calc(12.5px*var(--ts))] leading-snug">
              <input ref={i === 0 ? first : undefined} type="checkbox" checked={!!ticked[i]} className="mt-0.5 rounded border-border"
                onChange={() => setTicked(t => t.map((v, j) => j === i ? !v : v))} />
              <span>{b.text}</span>
            </label>
          )) : (
            <p className="text-[length:calc(12px*var(--ts))] text-ink-2 py-1.5 border-t border-border/60">No lines yet for this unit. Write one below; it will be offered again on the next day.</p>
          )}
          <textarea ref={ownBox} rows={2} value={own} onChange={e => setOwn(e.target.value)} placeholder="…or write your own"
            className="mt-2 w-full rounded-md border border-border bg-white px-2 py-1.5 text-[length:calc(12.5px*var(--ts))] outline-none focus:border-navy placeholder:text-ink-3" />
          <div className="flex justify-end gap-2 mt-3">
            <button onClick={onCancel} className="px-3 py-1.5 rounded-lg text-[length:calc(12.5px*var(--ts))] font-medium border border-rule-2 text-ink-2 hover:text-ink">Cancel</button>
            <button onClick={add} className="px-4 py-1.5 rounded-lg text-[length:calc(12.5px*var(--ts))] font-semibold bg-accent text-white hover:bg-accent-hover">Add to {p.wd}</button>
          </div>
        </div>
      </div>
    </Overlay>
  )
}
