'use client'

import { useEffect, useRef } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { BookGroup, Card } from '@/lib/monthPanel'

// ─── Due in {Month}: the units the class's plan has for the month, book by book ───
// A card is dragged onto a day, or clicked and then a day clicked. Live units
// first, then the ones coming next (greyed, still usable), then the placed
// ones, faded. Nothing here writes; the page does, when a unit is added.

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
  onAddOwn?: () => void
  showPlaced: boolean
  onShowPlaced: (v: boolean) => void
}

export default function MonthPanel({ groups, month, open, onToggle, picking, onPick, onDragStart, onDragEnd, showPlaced, onShowPlaced }: MonthPanelProps) {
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
        {groups.map(g => {
          const cards = showPlaced ? g.cards : g.cards.filter(c => c.state !== 'placed')
          const firstNext = cards.findIndex(c => c.state === 'next')
          return (
            <div key={g.book.placement_id} className="border-l-4 my-1.5 pb-1" style={{ borderLeftColor: g.book.color }}>
              <div className="px-2.5 pt-1 pb-1 text-[length:calc(12.5px*var(--ts))] font-bold text-ink">{g.book.name}</div>
              {cards.map((c, i) => {
                const done = c.n >= c.N
                const picked = !!picking && cardKey(picking) === cardKey(c)
                return (
                  <div key={cardKey(c)}>
                    {i === firstNext && <div className="px-2.5 pt-1.5 text-[length:calc(11px*var(--ts))] uppercase tracking-wide text-ink-3">coming next</div>}
                    <div
                      draggable
                      data-first-live={firstLive && cardKey(firstLive) === cardKey(c) ? '1' : undefined}
                      onDragStart={e => { e.dataTransfer.setData('text', cardKey(c)); e.dataTransfer.effectAllowed = 'copy'; onDragStart(c) }}
                      onDragEnd={() => onDragEnd?.()}
                      onClick={() => onPick(picked ? null : c)}
                      role="button" tabIndex={0} aria-pressed={picked}
                      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(picked ? null : c) } }}
                      title={`${c.badge ? `${c.badge} · ` : ''}${c.name}`}
                      className={`mx-2 my-1 px-2 py-1.5 rounded-md border bg-white cursor-grab active:cursor-grabbing select-none transition-colors ${
                        picked ? 'border-accent ring-2 ring-accent/50' : 'border-border hover:border-rule-2'
                      } ${c.state === 'placed' ? 'opacity-40' : c.state === 'next' ? 'opacity-70 bg-paper-2' : ''}`}>
                      {c.carryOver > 0 && !done && <div className="text-[length:calc(11px*var(--ts))] font-semibold text-warn mb-0.5">{c.carryOver} days left</div>}
                      <div className="flex items-baseline gap-2">
                        {c.badge && <span className="shrink-0 text-[length:calc(11px*var(--ts))] text-ink-3 min-w-[40px]">{c.badge}</span>}
                        <span className={`flex-1 min-w-0 text-[length:calc(12px*var(--ts))] leading-snug ${c.state === 'next' ? 'text-ink-2' : 'text-ink'}`}>{c.name}</span>
                      </div>
                      <div className={`text-right text-[length:calc(11px*var(--ts))] whitespace-nowrap ${done ? 'text-good font-semibold' : 'text-ink-3'}`}>{done ? '✓ ' : ''}{c.n} of {c.N} days</div>
                    </div>
                  </div>
                )
              })}
              {g.notOnPlan > 0 && <div className="px-2.5 pt-1 text-[length:calc(11px*var(--ts))] text-ink-3 leading-snug">+ {g.notOnPlan} more not on the plan · add them on Class plans</div>}
            </div>
          )
        })}
      </div>
      <label className="flex items-center gap-2 px-3 py-2 border-t border-border text-[length:calc(11.5px*var(--ts))] text-ink-2 cursor-pointer">
        <input type="checkbox" checked={showPlaced} onChange={e => onShowPlaced(e.target.checked)} className="rounded border-border" />
        Show placed
      </label>
    </aside>
  )
}
