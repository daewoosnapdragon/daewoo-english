// The book ladders: each subject's books from easiest to hardest, in the order Kyla gave
// (29 Nov 2026). Books by class draws them in a pop-up, marks last year's book and the next
// two steps, and the Bookshelf sorts a series by them. To change the order, edit LADDERS.
import type { CurriculumBook, CurriculumSeries, Strand } from '@/lib/curriculumCore'
import type { CurriculumPlacement, Term } from '@/lib/curriculumPacing'
import { PLACED_ENGLISH_CLASSES } from '@/types'

/** One series on a ladder; 'all' means every book in the series, by title. */
export interface LadderGroup { series: string; levels: string[] | 'all' }
/** A run of series climbed in order; `then` is the track a class steps into after the last rung. */
export interface LadderTrack { id: string; groups: LadderGroup[]; then?: string }
export interface Ladder { strand: Strand; tracks: LadderTrack[] }

export const LADDERS: Ladder[] = [
  {
    strand: 'reading',
    tracks: [{
      id: 'reading',
      groups: [
        { series: 'Easy Reading', levels: ['1', '1 Plus', '2', '2 Plus', '3', '3 Plus'] },
        { series: 'Rich Reading', levels: ['Basic 1', 'Basic 1 Plus', 'Basic 2', 'Basic 2 Plus', 'Basic 3', 'Basic 3 Plus', 'Intermediate 1', 'Intermediate 1 Plus', 'Intermediate 2', 'Intermediate 2 Plus', 'Intermediate 3', 'Intermediate 3 Plus'] },
        { series: 'Wonderskills Reading', levels: ['Intermediate 1', 'Intermediate 2', 'Intermediate 3', 'Advanced 1', 'Advanced 2', 'Advanced 3', 'Master 1', 'Master 2', 'Master 3'] },
        { series: 'Into Reading', levels: ['1', '2', '3', '4'] },
        { series: 'Novel study', levels: 'all' },
      ],
    }],
  },
  {
    strand: 'phonics',
    tracks: [
      { id: 'super-phonics', groups: [{ series: 'Super Phonics', levels: ['1', '2', '3', '4', '5'] }], then: 'science-of-reading' },
      { id: 'science-of-reading', groups: [{ series: 'Science of Reading', levels: ['1', '2', '3', '4', '5', '6', '7', '8', '9'] }] },
    ],
  },
  {
    strand: 'speaking',
    tracks: [{ id: 'speaking', groups: [{ series: 'Hand in Hand', levels: ['Starter', '1', '2', '3', '4', '5', '6'] }] }],
  },
]

export interface Rung { key: string; series: string; level: string; book: CurriculumBook | null; pickable: boolean }
export interface ResolvedTrack { id: string; then?: string; groups: { series: string; rungs: Rung[] }[] }
/** `bookRung` maps every matching book id (retired twins included) to the key of the rung it belongs to. */
export interface ResolvedLadder { strand: Strand; tracks: ResolvedTrack[]; bookRung?: Map<string, string> }

/** Lower case, single spaces, and a trailing "+" read as " Plus", so "1+" and "1 plus" match the rung "1 Plus". */
const norm = (s: string) => (s || '').trim().toLowerCase().replace(/\s*\+$/, ' plus').replace(/\s+/g, ' ')
const isRetired = (b: CurriculumBook | null) => !!b && b.status === 'retired'

/**
 * Lay the books onto the ladders. A rung with no book stays (book: null); a retired book stays
 * drawn but cannot be picked. Every other non-retired book comes back in `others`.
 */
export function resolveLadders(books: CurriculumBook[], series: CurriculumSeries[]): { ladders: ResolvedLadder[]; others: CurriculumBook[] } {
  const seriesIdsByName = new Map<string, Set<string>>()
  for (const s of series) {
    const k = norm(s.name)
    if (!seriesIdsByName.has(k)) seriesIdsByName.set(k, new Set())
    seriesIdsByName.get(k)!.add(s.id)
  }
  const used = new Set<string>()
  const booksOf = (name: string) => {
    const ids = seriesIdsByName.get(norm(name))
    return ids ? books.filter(b => ids.has(b.series_id)) : []
  }
  const ladders: ResolvedLadder[] = LADDERS.map(ladder => {
    const bookRung = new Map<string, string>()
    const tracks = ladder.tracks.map(track => {
      let index = 0
      const mk = (series: string, level: string, book: CurriculumBook | null): Rung => {
        if (book) used.add(book.id)
        return { key: `${track.id}:${index++}`, series, level, book, pickable: !!book && book.status !== 'retired' }
      }
      const groups = track.groups.map(g => {
        const inSeries = booksOf(g.series)
        if (g.levels === 'all') {
          const sorted = [...inSeries].sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }))
          return { series: g.series, rungs: sorted.map(b => { const rung = mk(g.series, b.level_number, b); bookRung.set(b.id, rung.key); return rung }) }
        }
        return {
          series: g.series,
          rungs: g.levels.map(level => {
            const hits = inSeries.filter(b => norm(b.level_number) === norm(level))
            const book = hits.find(b => b.status !== 'retired') ?? hits[0] ?? null
            const rung = mk(g.series, level, book)
            hits.forEach(h => bookRung.set(h.id, rung.key))
            return rung
          }),
        }
      })
      return { id: track.id, then: track.then, groups }
    })
    return { strand: ladder.strand, tracks, bookRung }
  })
  const others = books.filter(b => !used.has(b.id) && b.status !== 'retired')
  return { ladders, others }
}

export type Mark = 'last' | 'next' | 'jump' | 'lower'
const STRENGTH: Record<Mark, number> = { last: 4, next: 3, jump: 2, lower: 1 }
const TERM_RANK: Record<Term, number> = { spring: 0, year: 1, fall: 2 }

/**
 * Mark a ladder from last year's placements: the latest book on each track is `last`, the rungs
 * below it `lower`, and the next two steps up `next` and `jump` (retired rungs are stepped over,
 * missing ones count; at a track's end the walk carries on into its `then` track). With
 * `onlyLast` (a class that is new this year, not moving up) only the `last` mark is made.
 */
export function ladderMarks(ladder: ResolvedLadder, lastYear: CurriculumPlacement[], opts: { onlyLast?: boolean } = {}): Map<string, Mark> {
  const marks = new Map<string, Mark>()
  const put = (key: string, m: Mark) => {
    const cur = marks.get(key)
    if (!cur || STRENGTH[m] > STRENGTH[cur]) marks.set(key, m)
  }
  const trackById = new Map(ladder.tracks.map(t => [t.id, t]))
  const flat = (t: ResolvedTrack) => t.groups.flatMap(g => g.rungs)
  for (const track of ladder.tracks) {
    const rungs = flat(track)
    let bestAt = -1
    let bestRank = -1
    for (const p of lastYear) {
      const key = ladder.bookRung?.get(p.book_id)
      const at = rungs.findIndex(r => (key ? r.key === key : r.book?.id === p.book_id))
      if (at < 0) continue
      const rank = TERM_RANK[p.term] ?? -1
      if (rank > bestRank || (rank === bestRank && at > bestAt)) { bestRank = rank; bestAt = at }
    }
    if (bestAt < 0) continue
    if (!opts.onlyLast) rungs.slice(0, bestAt).forEach(r => put(r.key, 'lower'))
    put(rungs[bestAt].key, 'last')
    if (opts.onlyLast) continue
    // Walk forward over this track, then into the linked ones.
    const ahead: Rung[] = rungs.slice(bestAt + 1)
    const seen = new Set([track.id])
    let link = track.then
    while (link && !seen.has(link)) {
      seen.add(link)
      const t = trackById.get(link)
      if (!t) break
      ahead.push(...flat(t))
      link = t.then
    }
    const steps = ahead.filter(r => !isRetired(r.book))
    if (steps[0]) put(steps[0].key, 'next')
    if (steps[1]) put(steps[1].key, 'jump')
  }
  return marks
}

/** The classes either side of a placed class (same grade, the year being planned). */
export function neighbours(cls: string): { below: string | null; above: string | null } {
  const i = (PLACED_ENGLISH_CLASSES as string[]).indexOf(cls)
  if (i < 0) return { below: null, above: null }
  return { below: PLACED_ENGLISH_CLASSES[i - 1] ?? null, above: PLACED_ENGLISH_CLASSES[i + 1] ?? null }
}

/** Order two levels of a series by the ladder; levels not on it sort after, numerically. */
export function compareLevels(seriesName: string, a: string, b: string): number {
  const levels = LADDERS.flatMap(l => l.tracks.flatMap(t => t.groups))
    .find(g => norm(g.series) === norm(seriesName) && g.levels !== 'all')?.levels
  const list = Array.isArray(levels) ? levels.map(norm) : []
  const ia = list.indexOf(norm(a))
  const ib = list.indexOf(norm(b))
  if (ia >= 0 && ib >= 0) return ia - ib
  if (ia >= 0) return -1
  if (ib >= 0) return 1
  return a.localeCompare(b, undefined, { numeric: true })
}

/**
 * The modules a newly picked anthology (Into Reading) book starts with: the ones this class had last
 * year when they are known (and still exist in the book), otherwise every module. The teacher can change them.
 */
export function startingModules(lastYear: string[], all: string[]): string[] {
  const kept = all.filter(k => lastYear.includes(k))
  return kept.length ? kept : [...all]
}

/**
 * A book's place on its subject's ladder, for ordering the books one class has on a line: Science of Reading
 * 2, 3, 4… rather than the order they were placed in. Books off the ladders (a teacher's own) come last.
 */
export function ladderRank(seriesName: string | null | undefined, level: string | null | undefined): number {
  let at = 0
  for (const l of LADDERS) for (const t of l.tracks) for (const g of t.groups) {
    if (norm(g.series) === norm(seriesName || '')) {
      if (g.levels === 'all') return at + Math.min(99, parseInt(level || '', 10) || 0)
      const i = g.levels.map(norm).indexOf(norm(level || ''))
      return i >= 0 ? at + i : at + 99
    }
    at += 100
  }
  return 1_000_000
}

/** The key books on one line sort by after their term: ladder place, then when they were placed. */
export const lineOrderKey = (rank: number, createdAt: string) => `${String(rank).padStart(8, '0')}|${createdAt}`

/** ladderRank for a class's placement, looked up through its book and series. */
export function placementRank(pl: { book_id: string }, books: { id: string; series_id: string; level_number: string }[], series: { id: string; name: string }[]): number {
  const b = books.find(x => x.id === pl.book_id)
  return ladderRank(b ? series.find(s => s.id === b.series_id)?.name : '', b?.level_number)
}
