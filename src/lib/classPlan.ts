import type { CurriculumUnit } from '@/lib/curriculumCore'
import { viewShift, type CurriculumPlacement, type HolidayCounts, type SemesterLike, type Term, type YearWeeks } from '@/lib/curriculumPacing'

// ─── Class plans: the pure parts of the one pacing screen ──────────────────
// Which year opens, where follow-on books start, where added units go, how a
// pasted list becomes parts, which other classes share a book, and how a zoom
// maps to columns. See ClassPlanView.tsx.

/** The year the screen opens on: the newest academic year with a semester start date, else the active year, else none. */
export function defaultPlanningYear(semesters: SemesterLike[], activeYear: string | undefined): string {
  const years = semesters.filter(s => s.start_date).map(s => s.academic_year).sort()
  return years[years.length - 1] || activeYear || ''
}

/** Where each book starts, in year teaching weeks: at its term, or where the books before it end if they are still going. A book with no units spans 0 weeks; a pushed book may run past the year. */
export function followOnStarts(line: { id: string; term: Term; created_at: string; span: number }[], yw: YearWeeks, hc: HolidayCounts): Map<string, number> {
  const base = (b: { term: Term }) => viewShift(b.term, 'year', yw, hc)
  const sorted = [...line].sort((a, b) => base(a) - base(b) || a.created_at.localeCompare(b.created_at))
  const out = new Map<string, number>()
  let end = 0
  for (const b of sorted) {
    const start = Math.max(base(b), end)
    out.set(b.id, start)
    end = start + Math.max(0, b.span)
  }
  return out
}

/** Every row of a class's order for a book once `adding` is placed: new units go at their place in the book, existing rows keep their order, all numbered 1..n. Rows with an `id` already exist. */
export function insertInBookOrder(placed: { id: string; unit_id: string; sort_order: number }[], adding: CurriculumUnit[], bookUnits: CurriculumUnit[]): { id?: string; unit_id: string; sort_order: number }[] {
  const pos = new Map(bookUnits.map(u => [u.id, u.sort_order]))
  const at = (unitId: string) => pos.get(unitId) ?? Infinity
  const rows: { id?: string; unit_id: string; sort_order: number }[] = [...placed].sort((a, b) => a.sort_order - b.sort_order)
  const have = new Set(rows.map(r => r.unit_id))
  for (const u of [...adding].sort((a, b) => a.sort_order - b.sort_order)) {
    if (have.has(u.id)) continue
    have.add(u.id)
    const i = rows.findIndex(r => at(r.unit_id) > u.sort_order)
    rows.splice(i < 0 ? rows.length : i, 0, { unit_id: u.id, sort_order: 0 })
  }
  return rows.map((r, i) => ({ ...r, sort_order: i + 1 }))
}

/** One part per line, trimmed, blanks dropped; a repeated name gets (2), (3)...; at most 60. */
export function parseParts(text: string): string[] {
  const seen = new Map<string, number>()
  return text.split('\n').map(l => l.trim()).filter(Boolean).slice(0, 60).map(l => {
    const n = (seen.get(l) || 0) + 1
    seen.set(l, n)
    return n === 1 ? l : `${l} (${n})`
  })
}

/** Other classes on the same book in the same year (master plans only), by class then grade, at most 6. The class's own other grades are left out: they are on the same screen. */
export function othersOnBook(all: CurriculumPlacement[], pl: CurriculumPlacement): CurriculumPlacement[] {
  return all
    .filter(p => p.is_master && p.book_id === pl.book_id && p.academic_year === pl.academic_year && p.english_class !== pl.english_class)
    .sort((a, b) => a.english_class.localeCompare(b.english_class) || a.grade - b.grade)
    .slice(0, 6)
}

/** The columns a zoom shows: the whole year, or the spring or fall half of `n` columns where spring takes the first `springCols`. */
export function zoomWindow(view: 'year' | 'spring' | 'fall', springCols: number, n: number): { c0: number; c1: number } {
  if (view === 'spring') return { c0: 0, c1: springCols }
  if (view === 'fall') return { c0: springCols, c1: n }
  return { c0: 0, c1: n }
}

/** A book's units (as their sectionKey, in plan order) as runs: consecutive units of one section (a key other than 'other') make one run; a unit outside a section is a run of its own (key null). */
export function sectionRuns(keys: string[]): { key: string | null; from: number; to: number }[] {
  const out: { key: string | null; from: number; to: number }[] = []
  keys.forEach((k, i) => {
    const key = k && k !== 'other' ? k : null
    const last = out[out.length - 1]
    if (key && last && last.key === key) last.to = i
    else out.push({ key, from: i, to: i })
  })
  return out
}

/** Whether a book's units fall into sections: at least two units in a row share one (Science of Reading's Short Vowels, Digraphs...). */
export const hasSections = (keys: string[]) => sectionRuns(keys).some(r => r.key !== null && r.to > r.from)

/** The header columns (0-based, inside c0..c1) that get a month name: the window's first column, each column where a new month starts, and every
 *  column in `always` (the first week of the fall term: the year's weeks jump there). When a new month starts within `minGap` columns of the name
 *  before it, it takes that name's place, so a name never sits over weeks of a later month; a name in `always` is never replaced. */
export function monthLabelCols(mondays: string[], c0: number, c1: number, minGap: number, always: number[] = []): number[] {
  const keep = new Set(always)
  const out: number[] = []
  for (let i = c0; i < Math.min(c1, mondays.length); i++) {
    if (i > c0 && !keep.has(i) && mondays[i].slice(5, 7) === mondays[i - 1].slice(5, 7)) continue
    const prev = out[out.length - 1]
    if (prev !== undefined && i - prev < minGap) {
      if (keep.has(prev) && !keep.has(i)) continue
      out.pop()
    }
    out.push(i)
  }
  return out
}

/** The header columns (0-based) whose week number is shown when only every `every`th is: Week 1, 1 + every, ... of each term (numbers per term, as schoolWeekLabels). */
export function sparseWeekCols(weekNo: (number | null)[], every: number): number[] {
  return weekNo.flatMap((n, i) => n !== null && (n - 1) % Math.max(1, every) === 0 ? [i] : [])
}

/** The term end is a hard stop: how many weeks book `index` of a line (books in drawn order) can still grow before it, or a book after it, runs past its own
 *  term's end (`termEnd`; Infinity when it has none). A gap before a later book absorbs that much growth first; cut books are skipped. Negative when one is already over. */
export function lineRoom(books: { start: number; end: number; termEnd: number; cut?: boolean }[], index: number): number {
  return lineStop(books, index).room
}

/** lineRoom, and which book's term end it is (`by`, an index into `books`): the stop a drag is held at, for "Stopped at the end of Spring". */
export function lineStop(books: { start: number; end: number; termEnd: number; cut?: boolean }[], index: number): { room: number; by: number } {
  const me = books[index]
  if (!me) return { room: Infinity, by: -1 }
  let room = me.termEnd - me.end, by = index, gaps = 0, prevEnd = me.end
  for (let j = index + 1; j < books.length; j++) {
    const b = books[j]
    if (b.cut) continue
    gaps += Math.max(0, b.start - prevEnd)
    const r = b.termEnd - b.end + gaps
    if (r < room) { room = r; by = j }
    prevEnd = b.end
  }
  return { room, by }
}
