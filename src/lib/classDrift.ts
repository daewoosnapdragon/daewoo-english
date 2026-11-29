import type { LinkedDay } from '@/lib/lessonSync'
import { addDays, masterRows, mondayOf, type CurriculumPacing, type CurriculumPlacement } from '@/lib/curriculumPacing'
import { spreadEvenly } from '@/lib/yearPlan'

// ─── Class plans drift: where the class really is slides a book's plan ────
// Pure parts: the anchor (from linked lesson-plan rows or a stored tap), the
// re-anchored weeks, week labels and whole-module stretching.

export interface ClassTap { placement_id: string; unit_id: string; week_monday: string; set_by_name: string; set_at: string }
export interface Anchor { unitId: string; monday: string; source: 'plans' | 'tap'; setByName?: string; setAt?: string }

const LOOKAHEAD_DAYS = 42

/** Per placement of the shown class: the furthest unit (plan order) with a linked row, at its earliest date's Monday. A tap holds unless a plan row after its week
 *  is on the tap's unit or a later one (a review of an earlier unit after the tap never pulls the plan back). */
export function findAnchors(input: { linked: { grade: number; days: LinkedDay[] }[]; taps: ClassTap[]; placements: CurriculumPlacement[]; pacing: CurriculumPacing[]; today: string }): Map<string, Anchor> {
  const { linked, taps, placements, pacing, today } = input
  const limit = addDays(today, LOOKAHEAD_DAYS)
  const ids = new Set(placements.map(p => p.id))
  const out = new Map<string, Anchor>()
  for (const p of placements) {
    const order = new Map<string, number>()
    masterRows(pacing, p.id).slice().sort((a, b) => a.sort_order - b.sort_order).forEach((r, i) => { if (!order.has(r.unit_id)) order.set(r.unit_id, i) })
    if (!order.size) continue
    const mine: { date: string; unit_id: string }[] = []
    for (const g of linked) {
      if (g.grade !== p.grade) continue
      for (const d of g.days) {
        if (d.date > limit || !order.has(d.unit_id)) continue
        if (d.placement_id && ids.has(d.placement_id) ? d.placement_id === p.id : true) mine.push({ date: d.date, unit_id: d.unit_id })
      }
    }
    const tap = taps.find(t => t.placement_id === p.id && order.has(t.unit_id))
    const rows = tap ? mine.filter(r => r.date >= addDays(tap.week_monday, 7)) : mine
    let best: { unit_id: string; date: string } | null = null
    for (const r of rows) {
      if (!best) { best = r; continue }
      const o = order.get(r.unit_id)!, bo = order.get(best.unit_id)!
      if (o > bo || (o === bo && r.date < best.date)) best = r
    }
    if (best && tap && order.get(best.unit_id)! < order.get(tap.unit_id)!) best = null
    if (best) out.set(p.id, { unitId: best.unit_id, monday: mondayOf(best.date), source: 'plans' })
    else if (tap) out.set(p.id, { unitId: tap.unit_id, monday: tap.week_monday, source: 'tap', setByName: tap.set_by_name, setAt: tap.set_at })
  }
  return out
}

/** A book's lengths drawn from the anchor: unit `anchorIndex` starts exactly at `anchorStart` (teaching weeks). The space before it is filled in order (unit, its review, next unit, ...) with each taking its own length while space remains. The unit right before the anchor:
 *  with room for it and its review (behind, or on time), it keeps its review and takes all the rest as weeks (stretching); with less (ahead), its weeks come first and its review gets what is left (often 0). Anything that would run past is cut to 0. Later units and reviews are unchanged. An anchor earlier than the book's start (or the first unit) moves the start there and zeroes everything before. */
export function anchoredWeeks(start: number, weeks: number[], reviews: number[], anchorIndex: number, anchorStart: number): { start: number; weeks: number[]; reviews: number[] } {
  const w = weeks.slice(), r = weeks.map((_, i) => reviews[i] || 0)
  if (anchorIndex < 0 || anchorIndex >= weeks.length) return { start, weeks: w, reviews: r }
  if (anchorStart < start || anchorIndex === 0) {
    for (let i = 0; i < anchorIndex; i++) { w[i] = 0; r[i] = 0 }
    return { start: anchorStart, weeks: w, reviews: r }
  }
  let rest = Math.max(0, anchorStart - start)
  for (let i = 0; i < anchorIndex; i++) {
    if (i < anchorIndex - 1) {
      const wi = Math.min(w[i], rest); rest -= wi
      const ri = Math.min(r[i], rest); rest -= ri
      w[i] = wi; r[i] = ri
    } else if (rest >= w[i] + r[i] - 1e-9) {
      w[i] = rest - r[i]; rest = 0
    } else {
      const wi = Math.min(w[i], rest)
      r[i] = rest - wi; w[i] = wi; rest = 0
    }
  }
  return { start, weeks: w, reviews: r }
}

/** "Week N" for each column: teaching columns count per half, restarting at 1 when the half changes from spring to fall; others get none. */
export function weekLabels(cols: { half: 'spring' | 'fall'; teaching: boolean }[]): (number | null)[] {
  let n = 0, prev: 'spring' | 'fall' | null = null
  return cols.map(c => {
    if (c.half !== prev) { n = 0; prev = c.half }
    if (!c.teaching) return null
    return ++n
  })
}

/** The header's "Week N" for each year column (1-based in `off`): a column is unnumbered only when it is off for every grade (a school-wide holiday,
 *  or before the curriculum starts); a week off for some grades only keeps its number. Per half, as weekLabels. Shared by Class plans and All classes this week. */
export function schoolWeekLabels(halves: ('spring' | 'fall')[], off: Set<number>[]): (number | null)[] {
  return weekLabels(halves.map((half, i) => ({ half, teaching: !off.length || !off.every(s => s.has(i + 1)) })))
}

/** Stretches module `from`..`to` by `delta` weeks: the module's total snaps to whole weeks (min 1 week, half a week per story) and is spread over its stories in half weeks.
 *  No move leaves it as it is, and a module already shorter than its minimum is never grown by shrinking it. */
export function stretchModule(weeks: number[], from: number, to: number, delta: number): number[] {
  if (from < 0 || from > to || to >= weeks.length || !Math.round(delta)) return weeks.slice()
  let sum = 0
  for (let i = from; i <= to; i++) sum += weeks[i]
  const total = Math.max(Math.min(Math.max(1, 0.5 * (to - from + 1)), sum), Math.round(sum + delta))
  if (delta < 0 && total >= sum - 1e-9) return weeks.slice()
  const out = weeks.slice()
  spreadEvenly(total, to - from + 1).forEach((w, i) => { out[from + i] = w })
  return out
}

/** A subject line's books as drawn: in follow-on order (term start, then when assigned), each starts at its term or where the book before it is drawn to end; a re-anchored book is drawn by anchoredWeeks from there, and its drawn end is where the next book follows on.
 *  When the class is already in a book (its anchor) before the books ahead of it on the line are drawn to end, the class has moved on: those books are cut at its start,
 *  filled in order (unit, its review, next unit, ...) while space remains, the rest 0 (`cut`); a book starting after that point draws nothing. */
export function drawLine(line: { id: string; base: number; created_at: string; weeks: number[]; reviews: number[]; anchor?: { index: number; start: number } }[]): Map<string, { start: number; weeks: number[]; reviews: number[]; cut?: boolean }> {
  const sorted = [...line].sort((a, b) => a.base - b.base || a.created_at.localeCompare(b.created_at))
  const out = new Map<string, { start: number; weeks: number[]; reviews: number[]; cut?: boolean }>()
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)
  let end = 0
  for (const b of sorted) {
    const from = Math.max(b.base, end)
    const d = b.anchor ? anchoredWeeks(from, b.weeks, b.reviews, b.anchor.index, b.anchor.start) : { start: from, weeks: b.weeks.slice(), reviews: b.weeks.map((_, i) => b.reviews[i] || 0) }
    if (d.start < end - 1e-9) {
      for (const prev of Array.from(out.values())) {
        if (prev.start + sum(prev.weeks) + sum(prev.reviews) <= d.start + 1e-9) continue
        let rest = Math.max(0, d.start - prev.start)
        for (let i = 0; i < prev.weeks.length; i++) {
          const wi = Math.min(prev.weeks[i], rest); rest -= wi
          const ri = Math.min(prev.reviews[i], rest); rest -= ri
          prev.weeks[i] = wi; prev.reviews[i] = ri
        }
        prev.cut = true
      }
    }
    out.set(b.id, d)
    end = d.start + sum(d.weeks) + sum(d.reviews)
  }
  return out
}

/** "14 Dec" / "12월 14일". A date-only string is that day; a timestamp is read in the viewer's local time. */
export function dayLabel(iso: string, ko: boolean): string {
  const d = iso.length === 10 ? new Date(`${iso}T00:00:00`) : new Date(iso)
  return ko ? `${d.getMonth() + 1}월 ${d.getDate()}일` : `${d.getDate()} ${d.toLocaleDateString('en-GB', { month: 'short' })}`
}
