import type { LinkedDay } from '@/lib/lessonSync'
import { addDays, type CurriculumPacing } from '@/lib/curriculumPacing'
import type { BankLine, BookUnit, ClassBook } from '@/lib/planLinks'

export interface Card { placementId: string; unitId: string; badge: string; name: string; n: number; state: 'live' | 'next' | 'placed'; bank: BankLine[] }
export interface BookGroup { book: ClassBook; cards: Card[]; notOnPlan: number }

/** The teaching weeks a span covers: floor(start) to ceil(start + weeks) - 1 (a half-week touches its whole week). */
function weekRange(span: { start: number; weeks: number }): [number, number] {
  const first = Math.floor(span.start + 1e-9)
  const last = Math.ceil(span.start + span.weeks - 1e-9) - 1
  return [first, Math.max(first, last)]
}

export function touchesMonth(span: { start: number; weeks: number }, teachingWeekMondays: string[], monthFirst: string, monthLast: string): boolean {
  const [a, b] = weekRange(span)
  for (let i = a; i <= b; i++) {
    const m = teachingWeekMondays[i]
    if (!m) continue
    for (let d = 0; d < 5; d++) { const date = addDays(m, d); if (date >= monthFirst && date <= monthLast) return true }
  }
  return false
}

export function monthCards(input: {
  books: ClassBook[]
  drawn: Map<string, { start: number; weeks: number[]; reviews?: number[] }>
  rows: Map<string, CurriculumPacing[]>
  teachingWeekMondays: string[]
  linked: LinkedDay[]
  monthFirst: string
  monthLast: string
  /** How many units the book has in all (classBooks keeps only the planned ones when the book has pacing rows). */
  unitsInBook: (bookId: string) => number
}): BookGroup[] {
  const { teachingWeekMondays: mondays, monthFirst, monthLast } = input
  return input.books.map(book => {
    const pid = book.placement_id
    const rows = (input.rows.get(pid) || []).slice().sort((a, b) => a.sort_order - b.sort_order)
    const drawn = input.drawn.get(pid)
    const byId = new Map<string, BookUnit>(book.units.map(u => [u.id, u]))
    const live: Card[] = [], next: Card[] = [], placed: Card[] = []
    // Each unit with its drawn span and the distinct days linked to it, in plan order.
    const items: { u: BookUnit; w: number; start: number; n: number }[] = []
    let at = drawn ? drawn.start : 0
    rows.forEach((row, i) => {
      const u = byId.get(row.unit_id)
      const w = drawn ? (drawn.weeks[i] ?? 0) : 0
      const start = at
      at += w + (drawn?.reviews?.[i] ?? 0)
      if (!u || !drawn) return
      const mine = input.linked.filter(d => d.unit_id === u.id && (!d.placement_id || d.placement_id === pid))
      items.push({ u, w, start, n: new Set(mine.map(d => d.date)).size })
    })
    items.forEach(({ u, w, start, n }, i) => {
      // Placed once the class has moved on: a later unit has at least one planned day.
      const isPlaced = items.slice(i + 1).some(x => x.n > 0)
      let state: Card['state']
      if (isPlaced) state = 'placed'
      else if (w > 0 && touchesMonth({ start, weeks: w }, mondays, monthFirst, monthLast)) state = 'live'
      else if (w > 0) {
        const last = mondays[weekRange({ start, weeks: w })[1]]
        state = last && addDays(last, 4) < monthFirst ? 'live' : 'next'
      } else state = 'next'
      const card: Card = { placementId: pid, unitId: u.id, badge: u.badge, name: u.name, n, state, bank: u.objectives }
      ;(state === 'live' ? live : state === 'next' ? next : placed).push(card)
    })
    const cards = [...live, ...next, ...placed]
    return { book, cards, notOnPlan: Math.max(0, input.unitsInBook(book.book_id) - cards.length) }
  })
}

/**
 * Why a unit cannot go on a day, in plain words, for the toast after a click or drop there:
 * the school calendar's name for the day when it has one, else the grade's weekday with no class,
 * else a plain "off".
 */
export function dayOffMessage(grade: number | string, why: { offTitle?: string | null; noClassWeekday?: string | null }): string {
  const title = why.offTitle?.trim()
  if (title) return `${title}: no Grade ${grade} class that day`
  if (why.noClassWeekday) return `No Grade ${grade} class on ${why.noClassWeekday}s`
  return `That day is off for Grade ${grade}`
}
