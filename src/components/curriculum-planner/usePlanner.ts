'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchCatalogue, type Catalogue } from '@/lib/curriculumData'
import { fetchPlacements } from '@/lib/curriculumPlacementsData'
import { isCurriculumMissing } from '@/lib/curriculumCore'
import { isPlacementsMissing, type CurriculumPacing, type CurriculumPlacement, type UnitDone } from '@/lib/curriculumPacing'

// ─── Everything the planner pages read ───────────────────────────
// The catalogue (series, books, units, lessons, resources, skills) and the
// class plans (placements, their unit rows, Done ticks), loaded once and
// reloaded after a save. `missing` names the migration that has not been
// run yet, if any.

export interface Planner extends Catalogue {
  placements: CurriculumPlacement[]; pacing: CurriculumPacing[]; done: UnitDone[]; loading: boolean; missing: 'catalogue' | 'placements' | null
  /** Everything again: the bookshelf and the plans. */
  reload: () => Promise<void>
  /** Only the plans (placements, plan rows, done ticks): what a drag or a review change touches. Much lighter than reload. */
  reloadPlans: () => Promise<void>
  /** Shows saved plan-row changes at once, before reloadPlans answers. */
  patchPacing: (patches: { id: string; weeks?: number; review_weeks?: number }[]) => void
}

const EMPTY: Catalogue = { series: [], books: [], units: [], lessons: [], resources: [], skills: [], objectives: [] }

/** `enabled` false loads nothing, for a page that only needs the planner for some viewers. */
export function usePlanner(enabled = true): Planner {
  const [cat, setCat] = useState<Catalogue>(EMPTY)
  const [placements, setPlacements] = useState<CurriculumPlacement[]>([])
  const [pacing, setPacing] = useState<CurriculumPacing[]>([])
  const [done, setDone] = useState<UnitDone[]>([])
  const [loading, setLoading] = useState(true)
  const [missing, setMissing] = useState<'catalogue' | 'placements' | null>(null)
  // Only the newest read of the plans is used: one that started before a later change (or a later read) is dropped,
  // so a quick second drag never flashes back to the rows before it.
  const plansSeq = useRef(0)
  const reload = useCallback(async () => {
    const mySeq = ++plansSeq.current
    const [c, p] = await Promise.all([fetchCatalogue(), fetchPlacements()])
    if (c.error && isCurriculumMissing(c.error)) { setMissing('catalogue'); setLoading(false); return }
    setCat(c.data)
    if (p.error && isPlacementsMissing(p.error)) { setMissing('placements'); setLoading(false); return }
    if (mySeq === plansSeq.current) { setPlacements(p.placements); setPacing(p.pacing); setDone(p.done) }
    setMissing(null); setLoading(false)
  }, [])
  const reloadPlans = useCallback(async () => {
    const mySeq = ++plansSeq.current
    const p = await fetchPlacements()
    if (p.error || mySeq !== plansSeq.current) return
    setPlacements(p.placements); setPacing(p.pacing); setDone(p.done)
  }, [])
  const patchPacing = useCallback((patches: { id: string; weeks?: number; review_weeks?: number }[]) => {
    plansSeq.current++
    const by = new Map(patches.map(x => [x.id, x]))
    setPacing(rows => rows.map(r => { const x = by.get(r.id); return x ? { ...r, ...(x.weeks !== undefined ? { weeks: x.weeks } : {}), ...(x.review_weeks !== undefined ? { review_weeks: x.review_weeks } : {}) } : r }))
  }, [])
  useEffect(() => { if (enabled) reload(); else setLoading(false) }, [reload, enabled])
  return { ...cat, placements, pacing, done, loading, missing, reload, reloadPlans, patchPacing }
}
