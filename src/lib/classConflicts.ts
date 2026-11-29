// Clashes between the classes on Books by class: the same book (or the same Into Reading modules)
// in neighbouring classes, a class out of order with the one either side, and a book easier than
// last year's. Only warnings; nothing here blocks a save.
import type { CurriculumBook, CurriculumSeries } from '@/lib/curriculumCore'
import type { CurriculumPlacement, Term } from '@/lib/curriculumPacing'
import { moduleRanges } from '@/lib/curriculumPacing'
import { LADDERS, neighbours, resolveLadders } from '@/lib/bookLadder'
import { lastYearFor } from '@/lib/yearPlan'

export type ConflictKind = 'same-book' | 'same-modules' | 'harder-than-above' | 'easier-than-below' | 'backwards'
export interface Conflict { kind: ConflictKind; otherClass: string | null; otherBookId: string; modules?: string[] }
export interface ConflictInput {
  placements: CurriculumPlacement[]; year: string; prevYear: string
  books: CurriculumBook[]; series: CurriculumSeries[]
  /** Module keys for an anthology placement, [] otherwise. */
  modulesOf: (pl: CurriculumPlacement) => string[]
}

const SHARED = new Set(['hand in hand', 'super phonics', 'science of reading'])
const TERM_RANK: Record<Term, number> = { spring: 0, year: 1, fall: 2 }
const termsOverlap = (a: Term, b: Term) => a === b || a === 'year' || b === 'year'

interface Top { idx: number; pl: CurriculumPlacement }

export function findConflicts(input: ConflictInput): Map<string, Conflict[]> {
  const { placements, year, prevYear, books, series, modulesOf } = input
  const out = new Map<string, Conflict[]>()
  const add = (id: string, c: Conflict) => {
    const list = out.get(id) ?? []
    if (!list.some(x => x.kind === c.kind && x.otherClass === c.otherClass && x.otherBookId === c.otherBookId)) list.push(c)
    out.set(id, list)
  }
  const bookById = new Map(books.map(b => [b.id, b]))
  const seriesById = new Map(series.map(s => [s.id, s]))
  const rungOf = new Map<string, { track: string; idx: number }>()
  resolveLadders(books, series).ladders.forEach((l, li) => {
    // Every book of an 'all' group (Novel study) shares the group's first rung: novels tie with each other.
    const tied = new Map<string, number>()
    l.tracks.forEach((t, ti) => t.groups.forEach((g, gi) => {
      if (LADDERS[li]?.tracks[ti]?.groups[gi]?.levels === 'all' && g.rungs.length) {
        const first = g.rungs[0].key
        for (const r of g.rungs) tied.set(r.key, Number(first.slice(first.lastIndexOf(':') + 1)))
      }
    }))
    l.bookRung?.forEach((key, bookId) => {
      const at = key.lastIndexOf(':')
      const idx = tied.get(key) ?? Number(key.slice(at + 1))
      rungOf.set(bookId, { track: key.slice(0, at), idx })
    })
  })
  /** Where a book sits on a ladder (a retired book by its rung); nothing for a book with no series or one off the ladders. */
  const rung = (bookId: string) => {
    const b = bookById.get(bookId)
    if (!b || !seriesById.has(b.series_id)) return null
    return rungOf.get(bookId) ?? null
  }
  /** The hardest placement per ladder track (ties: the later term). */
  const hardest = (pls: CurriculumPlacement[]) => {
    const top = new Map<string, Top>()
    for (const p of pls) {
      const r = rung(p.book_id)
      if (!r) continue
      const cur = top.get(r.track)
      if (!cur || r.idx > cur.idx || (r.idx === cur.idx && TERM_RANK[p.term] > TERM_RANK[cur.pl.term])) top.set(r.track, { idx: r.idx, pl: p })
    }
    return top
  }

  const mine = placements.filter(p => p.is_master && p.academic_year === year)
  const groups = new Map<string, CurriculumPlacement[]>()
  for (const p of mine) {
    const k = `${p.english_class}|${p.grade}`
    groups.set(k, [...(groups.get(k) ?? []), p])
  }

  for (const [key, pls] of Array.from(groups)) {
    const [cls, g] = [key.slice(0, key.lastIndexOf('|')), Number(key.slice(key.lastIndexOf('|') + 1))]
    const { above } = neighbours(cls)
    const aboveGroup = above ? groups.get(`${above}|${g}`) : undefined

    if (aboveGroup) {
      // Same book / same modules, both sides, for each pair of neighbouring classes.
      for (const p of pls) for (const q of aboveGroup) {
        if (p.book_id !== q.book_id || !termsOverlap(p.term, q.term)) continue
        const b = bookById.get(p.book_id)
        const s = b && seriesById.get(b.series_id)
        if (!b || !s || SHARED.has(s.name.trim().toLowerCase())) continue
        if (s.kind === 'anthology') {
          const qm = new Set(modulesOf(q))
          const both = modulesOf(p).filter(m => qm.has(m))
          if (!both.length) continue
          add(p.id, { kind: 'same-modules', otherClass: above, otherBookId: q.book_id, modules: both })
          add(q.id, { kind: 'same-modules', otherClass: cls, otherBookId: p.book_id, modules: both })
        } else if (s.strand === 'reading') {
          add(p.id, { kind: 'same-book', otherClass: above, otherBookId: q.book_id })
          add(q.id, { kind: 'same-book', otherClass: cls, otherBookId: p.book_id })
        }
      }
      // Harder than the class above: the lower class must not be further along on a track.
      const mineTop = hardest(pls), aboveTop = hardest(aboveGroup)
      for (const [track, m] of Array.from(mineTop)) {
        const a = aboveTop.get(track)
        if (!a || m.idx <= a.idx) continue
        add(m.pl.id, { kind: 'harder-than-above', otherClass: above, otherBookId: a.pl.book_id })
        add(a.pl.id, { kind: 'easier-than-below', otherClass: cls, otherBookId: m.pl.book_id })
      }
    }

    // Easier than last year (G1 has no grade below, so nothing to compare).
    if (g > 1) {
      const lastTop = hardest(lastYearFor(placements, cls, g, prevYear, () => true).placements)
      const nowTop = hardest(pls)
      for (const [track, m] of Array.from(nowTop)) {
        const l = lastTop.get(track)
        if (l && m.idx < l.idx) add(m.pl.id, { kind: 'backwards', otherClass: null, otherBookId: l.pl.book_id })
      }
    }
  }
  return out
}

/** One line for a flag; `grade` is the grade of the placement it sits on. */
export function conflictText(c: Conflict, grade: number, bookName: (bookId: string) => string, ko: boolean): string {
  const who = `${c.otherClass} G${grade}`
  const book = bookName(c.otherBookId)
  switch (c.kind) {
    case 'same-book': return ko ? `${who}와 같은 책` : `Same book as ${who}`
    case 'same-modules': { const m = moduleRanges(c.modules ?? []); return ko ? `${who}와 같은 모듈: ${m}` : `Same modules as ${who}: ${m}` }
    case 'harder-than-above': return ko ? `${who}보다 어려움: ${book}` : `Harder than ${who}: ${book}`
    case 'easier-than-below': return ko ? `${who}보다 쉬움: ${book}` : `Easier than ${who}: ${book}`
    case 'backwards': return ko ? `작년보다 쉬움: ${book}` : `Easier than last year: ${book}`
  }
}

/** One flag on a class's books, in words: which book (by grade) and why. */
export interface ClassFlag { grade: number; placementId: string; book: string; reason: string; text: string }

/**
 * Every flag on one class's books for the year, by grade then book, so the reasons can sit under the
 * class row and in the approve confirms (nobody in a meeting can hover a chip).
 */
export function classFlags(
  cls: string, year: string, placements: CurriculumPlacement[], flags: Map<string, Conflict[]>,
  bookName: (bookId: string) => string, ko: boolean,
): ClassFlag[] {
  const out: ClassFlag[] = []
  for (const p of placements) {
    if (!p.is_master || p.english_class !== cls || p.academic_year !== year) continue
    const book = bookName(p.book_id)
    for (const c of flags.get(p.id) ?? []) {
      const reason = conflictText(c, p.grade, bookName, ko)
      out.push({ grade: p.grade, placementId: p.id, book, reason, text: ko ? `${p.grade}학년 ${book} — ${reason}` : `G${p.grade} ${book} — ${reason}` })
    }
  }
  return out.sort((a, b) => a.grade - b.grade || a.book.localeCompare(b.book))
}

/** A class's flags as lines for a confirm, at most `max` of them, then "+N more". */
export function flagLines(list: ClassFlag[], ko: boolean, max = 3): string[] {
  const lines = list.slice(0, max).map(f => `• ${f.text}`)
  if (list.length > max) lines.push(ko ? `• 외 ${list.length - max}건` : `• +${list.length - max} more`)
  return lines
}
