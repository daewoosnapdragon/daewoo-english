'use client'

import { useEffect, useMemo, useState } from 'react'
import { useApp } from '@/lib/context'
import { GRADES } from '@/types'
import { loadAwayDays, type AwayDay } from '@/lib/calendarDays'
import type { CurriculumBook, CurriculumSeries, Strand } from '@/lib/curriculumCore'
import { addDays, curriculumStart, holidayWeeks, masterRows, reviewOf, viewShift, viewWeeks, type CurriculumPlacement, type HolidayCounts, type Week, type YearWeeks } from '@/lib/curriculumPacing'
import { drawLine, findAnchors, type Anchor, type ClassTap } from '@/lib/classDrift'
import { fetchTaps } from '@/lib/classDriftData'
import { lineOrderKey, placementRank } from '@/lib/bookLadder'
import { fetchLinked } from '@/lib/lessonSyncData'
import type { LinkedDay } from '@/lib/lessonSync'
import { fillYearWeeks, teachingAtColumn } from '@/lib/yearPlan'
import type { Planner } from './usePlanner'

// ─── One class's year as drawn: weeks, holiday weeks per grade, where the class is, and each book's drawn line ───
// Shared by Class plans and Lesson Plans. Drawn only, never saved.

export interface Hol { hc: HolidayCounts; cols: Set<number>; names: Map<number, string>; sets: { spring: Set<number>; fall: Set<number> } }
export type Drawn = { start: number; weeks: number[]; reviews: number[]; cut?: boolean }

export interface ClassDrift {
  yw: YearWeeks; weeks: Week[]; hol: Record<number, Hol>; live: boolean; tapsMissing: boolean
  anchors: Map<string, Anchor>
  drawnOf: (pl: CurriculumPlacement) => Drawn
  teachingWeekMondays: (grade: number) => string[]   // Monday of each teaching week in order, holiday columns skipped
  reload: () => void                                 // re-fetch linked rows and taps
  /** A half with no dates in Settings, assumed (and shaded on Class plans). */
  assumed: { spring: boolean; fall: boolean }
  /** Where the class is in a book, when it can be drawn: its anchor unit (index in plan order) and the anchor week's start in year teaching weeks. */
  anchorOf: (pl: CurriculumPlacement) => { anchor: Anchor; index: number; start: number } | null
  /** Each book on a subject line as drawn, by placement id. */
  drawnOn: (grade: number, strand: Strand) => Map<string, Drawn>
}

/** Today in this browser's own time zone, YYYY-MM-DD. */
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

export function useClassDrift(p: Planner, cls: string, year: string, opts?: { draft?: { id: string; weeks: number[] } | null }): ClassDrift {
  const { semesters } = useApp()
  const theYear = year
  const draft = opts?.draft ?? null

  // Both halves always: a half with no dates in Settings is assumed (and shaded).
  const { yw, assumed } = useMemo(() => fillYearWeeks(semesters, theYear), [semesters, theYear])
  const weeks = useMemo(() => viewWeeks(yw, 'year'), [yw])
  const N = weeks.length

  // Each grade's days off: three or more in a week make it a holiday week, which is hatched and not counted.
  const [away, setAway] = useState<Record<number, AwayDay[]>>({})
  useEffect(() => {
    if (!theYear) { setAway({}); return }
    const from = yw.spring[0]?.monday, to = yw.fall[yw.fall.length - 1]?.friday
    if (!from || !to) { setAway({}); return }
    let on = true
    Promise.all(GRADES.map(g => loadAwayDays(from, to, g).then(a => [g, a] as const))).then(all => { if (on) setAway(Object.fromEntries(all)) })
    return () => { on = false }
  }, [yw, theYear])
  const hol = useMemo(() => {
    const out: Record<number, Hol> = {}
    for (const g of GRADES) {
      const a = away[g] || []
      const hs = holidayWeeks(a, yw.spring, curriculumStart(semesters, theYear, 'spring')), hf = holidayWeeks(a, yw.fall, curriculumStart(semesters, theYear, 'fall'))
      const names = new Map<number, string>()
      hs.forEach((nm, n) => names.set(n, nm))
      hf.forEach((nm, n) => names.set(n + yw.spring.length, nm))
      out[g] = { hc: { spring: hs.size, fall: hf.size }, cols: new Set(names.keys()), names, sets: { spring: new Set(hs.keys()), fall: new Set(hf.keys()) } }
    }
    return out
  }, [away, yw, semesters, theYear])

  const seriesOf = (b: CurriculumBook | undefined): CurriculumSeries | undefined => b ? p.series.find(s => s.id === b.series_id) : undefined
  const bookOf = (pl: CurriculumPlacement) => p.books.find(b => b.id === pl.book_id)
  const strandOf = (pl: CurriculumPlacement): Strand => seriesOf(bookOf(pl))?.strand || 'other'
  const mine = theYear ? p.placements.filter(x => x.english_class === cls && x.academic_year === theYear && x.is_master) : []

  // ─── Where the class is: linked lesson-plan rows (five grades) and We're on this now taps, for this class and year ───
  // Kept with the class and year they were read for, so a reply for another class (or a late one) is never used.
  const driftKey = `${cls}|${theYear}`
  const [drift, setDrift] = useState<{ key: string; linked: { grade: number; days: LinkedDay[] }[]; taps: ClassTap[]; missing: boolean } | null>(null)
  const [driftTick, setDriftTick] = useState(0)
  const mineIds = mine.map(x => x.id).sort().join(',')
  const yFrom = yw.spring[0]?.monday || yw.fall[0]?.monday, yLast = yw.fall[yw.fall.length - 1]?.monday || yw.spring[yw.spring.length - 1]?.monday
  useEffect(() => {
    if (p.loading) return
    if (!theYear || !yFrom || !yLast) { setDrift({ key: driftKey, linked: [], taps: [], missing: false }); return }
    let on = true
    const to = addDays(yLast, 6)
    Promise.all([
      Promise.all(GRADES.map(g => fetchLinked(cls, g, yFrom, to).catch(() => [] as LinkedDay[]).then(days => ({ grade: g, days })))),
      fetchTaps(mineIds ? mineIds.split(',') : []).catch(() => ({ data: [] as ClassTap[], missing: false, error: null })),
    ]).then(([linked, t]) => { if (on) setDrift({ key: driftKey, linked, taps: t.data, missing: t.missing }) })
      // Should the load fail, the plan is drawn as saved.
      .catch(() => { if (on) setDrift({ key: driftKey, linked: [], taps: [], missing: false }) })
    return () => { on = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [driftKey, yFrom, yLast, mineIds, driftTick, p.loading])
  // The lanes wait for this class and year's rows and taps (so the bars never jump once they arrive); a tap read again keeps the drawing meanwhile.
  const live = drift && drift.key === driftKey ? drift : null
  /** Per book of this class: where the class is (latest unit with a lesson-plan row, or a tap). Only drawn when its week is in this year's columns. */
  const anchors = useMemo(() => live ? findAnchors({ linked: live.linked, taps: live.taps, placements: mine, pacing: p.pacing, today: localToday() }) : new Map<string, Anchor>(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [live, p.placements, p.pacing, cls, theYear])

  // A book's rows in plan order, read once per render.
  const rowsCache = new Map<string, ReturnType<typeof masterRows>>()
  const rowsOf = (plId: string) => { let r = rowsCache.get(plId); if (!r) { r = masterRows(p.pacing, plId).sort((a, b) => a.sort_order - b.sort_order); rowsCache.set(plId, r) } return r }
  /** The weeks a book is drawn from before re-anchoring: its stored lengths, or while it is dragged its draft. */
  const weeksOf = (plId: string) => draft && draft.id === plId ? draft.weeks : rowsOf(plId).map(r => Math.max(0.5, Number(r.weeks) || 0))
  /** Where a book's term starts, in year teaching weeks. */
  const termBase = (pl: CurriculumPlacement) => viewShift(pl.term, 'year', yw, hol[pl.grade].hc)
  /** A week outside this year's columns (another year shown), or a unit taken off the plan, changes nothing. */
  const anchorOf = (pl: CurriculumPlacement): { anchor: Anchor; index: number; start: number } | null => {
    const a = anchors.get(pl.id), h = hol[pl.grade]
    if (!a || !h) return null
    const col = weeks.findIndex(w => w.monday === a.monday) + 1
    const index = rowsOf(pl.id).findIndex(r => r.unit_id === a.unitId)
    if (col < 1 || index < 0) return null
    return { anchor: a, index, start: teachingAtColumn(col - 1, h.cols, N) }
  }

  // ─── Follow-on: books on one subject line run one after another ───
  const lineOf = (grade: number, strand: Strand) => mine.filter(x => x.grade === grade && strandOf(x) === strand)
  /** Each book on a line as drawn: re-anchored where the class has moved. A dragged book is drawn from its draft, so the books after it move live. */
  const drawnOn = (grade: number, strand: Strand): Map<string, Drawn> => drawLine(lineOf(grade, strand).map(pl => {
    const an = anchorOf(pl)
    return { id: pl.id, base: termBase(pl), created_at: lineOrderKey(placementRank(pl, p.books, p.series), pl.created_at), weeks: weeksOf(pl.id), reviews: rowsOf(pl.id).map(reviewOf), anchor: an ? { index: an.index, start: an.start } : undefined }
  }))
  const drawnOf = (pl: CurriculumPlacement): Drawn => drawnOn(pl.grade, strandOf(pl)).get(pl.id) ?? { start: termBase(pl), weeks: weeksOf(pl.id), reviews: rowsOf(pl.id).map(reviewOf) }

  /** The Monday of each year column that is not a holiday column for the grade, in order. */
  const teachingWeekMondays = (grade: number) => { const cols = hol[grade]?.cols; return weeks.filter((_, i) => !cols?.has(i + 1)).map(w => w.monday) }

  return {
    yw, weeks, hol, live: !!live, tapsMissing: !!live?.missing, anchors, drawnOf, teachingWeekMondays,
    reload: () => setDriftTick(t => t + 1),
    assumed, anchorOf, drawnOn,
  }
}
