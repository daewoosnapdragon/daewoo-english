import { supabase } from '@/lib/supabase'
import { pacingPatchesJson, tryRpc } from '@/lib/curriculumRpc'
import { fetchAll } from '@/lib/fetchAll'
import { logActivity } from '@/lib/activity'
import { insertInBookOrder, parseParts } from '@/lib/classPlan'
import { saveBook, saveSeries, saveUnit, saveObjective } from '@/lib/curriculumData'
import { norm } from '@/lib/planLinks'
import { pacingRestorePlan, restoreIsEmpty, snapshotTouches, type PacingRowLike, type PacingSnapshot } from '@/lib/pacingUndo'
import { isOwnSeries, type CurriculumBook, type CurriculumSeries, type CurriculumUnit, type Strand } from '@/lib/curriculumCore'
import { type CurriculumPacing, type CurriculumPlacement, type SemesterLike, type Term, type UnitDone } from '@/lib/curriculumPacing'

// ─── Class plans: the reads and writes ───────────────────────────
// A book for a class and grade (a placement) is created with a plan row for
// each chosen unit, in the book's order, at the unit's suggested weeks.
// Admin then changes weeks, reorders, drops a unit the class will not do,
// puts one back, or sets an aim date. Errors come back as a message (null
// when it worked).

const msg = (e: { message?: string } | null | undefined) => e?.message || null
const PATH = '/curriculum'

export async function fetchPlacements(): Promise<{ placements: CurriculumPlacement[]; pacing: CurriculumPacing[]; done: UnitDone[]; error: string | null }> {
  // Paged: plan rows pass Supabase's 1000-row cap within a year (see fetchAll.ts).
  const [p, c, d] = await Promise.all([
    fetchAll<any>((f, t) => supabase.from('curriculum_placements').select('*').order('created_at').order('id').range(f, t)),
    fetchPacingRows(),
    // Done ticks: a database without migration-curriculum-class-plans.sql simply has none.
    fetchAll<any>((f, t) => supabase.from('curriculum_unit_done').select('*').order('id').range(f, t)),
  ])
  return {
    placements: ((p.data || []) as any[]).map(x => ({ ...x, aim_date: x.aim_date || null })) as CurriculumPlacement[],
    // Teachers' own copies from the old class boards are not read: one plan per book.
    pacing: ((c.data || []) as any[]).filter(x => (x.owner || 'master') === 'master').map(x => ({ ...x, weeks: Number(x.weeks), review_weeks: Number(x.review_weeks) || 0, owner: 'master' })) as CurriculumPacing[],
    done: d.error ? [] : (d.data || []) as UnitDone[],
    error: p.error?.message || c.error?.message || null,
  }
}

const PACING_COLS = 'id, placement_id, unit_id, sort_order, weeks, owner, created_at, updated_at'
const missingReview = (m: string | null | undefined) => !!m && /review_weeks/.test(m)
/** Plan rows with their review weeks; a database without migration-curriculum-review-weeks.sql is read without them. */
async function fetchPacingRows() {
  const read = (cols: string) => fetchAll<any>((f, t) => supabase.from('curriculum_pacing').select(cols).order('sort_order').order('id').range(f, t))
  const r = await read(`${PACING_COLS}, review_weeks`)
  return missingReview(r.error?.message) ? read(PACING_COLS) : r
}

/** Sets review weeks after units (0 takes a review out). Several rows at once for "Review after every section". */
export async function setReviewWeeks(patches: { id: string; review_weeks: number }[], label: string): Promise<string | null> {
  if (!patches.length) return null
  const results = await Promise.all(patches.map(x => supabase.from('curriculum_pacing').update({ review_weeks: Math.max(0, Math.round(x.review_weeks * 2) / 2), updated_at: new Date().toISOString() }).eq('id', x.id)))
  const err = results.find(r => r.error)?.error
  if (missingReview(err?.message)) return 'Review weeks need a one-time database update: run supabase/migration-curriculum-review-weeks.sql in the Supabase SQL Editor.'
  if (!err) logActivity('edited', `Pacing: review weeks in ${label}`, { path: PATH })
  return msg(err)
}

export interface PlacementDraft { book_id: string; english_class: string; grade: number; academic_year: string; term: Term }

/** Places a book with the given units (every unit of a sequence book, the chosen stories of an anthology), each with the unit's default weeks. */
export async function createPlacement(d: PlacementDraft, units: CurriculumUnit[], teacherId: string, label: string): Promise<{ id: string | null; error: string | null }> {
  // In one transaction when the database has the function: never a placement without its units.
  const rowsJson = [...units].sort((a, b) => a.sort_order - b.sort_order).map((u, i) => ({ unit_id: u.id, sort_order: i + 1, weeks: u.default_weeks || 2 }))
  const r = await tryRpc<string>('curriculum_create_placement', { p_book: d.book_id, p_class: d.english_class, p_grade: d.grade, p_year: d.academic_year, p_term: d.term, p_by: teacherId, p_rows: rowsJson })
  if (!r.missing) {
    if (r.error) return { id: null, error: /duplicate|unique/i.test(r.error) ? 'That book is already placed here for this term.' : r.error }
    logActivity('created', `Placed ${label} in ${d.english_class} G${d.grade}, ${d.term} ${d.academic_year}`, { path: PATH })
    return { id: r.data, error: null }
  }
  const { data, error } = await supabase.from('curriculum_placements').insert({ ...d, is_master: true, created_by: teacherId }).select('id').single()
  if (error) return { id: null, error: /duplicate|unique/i.test(error.message) ? 'That book is already placed here for this term.' : error.message }
  const rows = [...units].sort((a, b) => a.sort_order - b.sort_order).map((u, i) => ({ placement_id: data.id, unit_id: u.id, sort_order: i + 1, weeks: u.default_weeks || 2, owner: 'master' }))
  if (rows.length) {
    const { error: e } = await supabase.from('curriculum_pacing').insert(rows)
    if (e) return { id: data.id, error: e.message }
  }
  logActivity('created', `Placed ${label} in ${d.english_class} G${d.grade}, ${d.term} ${d.academic_year}`, { path: PATH })
  return { id: data.id, error: null }
}

export async function updatePlacementTerm(id: string, term: Term, label: string): Promise<string | null> {
  const { error } = await supabase.from('curriculum_placements').update({ term, updated_at: new Date().toISOString() }).eq('id', id)
  if (!error) logActivity('edited', `Placement: ${label} now ${term}`, { key: id, path: PATH })
  return msg(error)
}

export async function deletePlacement(id: string, label: string): Promise<string | null> {
  const { error } = await supabase.from('curriculum_placements').delete().eq('id', id)
  if (!error) logActivity('deleted', `Placement: ${label}`, { path: PATH })
  return msg(error)
}

/**
 * Takes a whole book off one class's plan from Class plans: the placement goes, and its plan rows with it.
 * A book the teachers made themselves (series "Other", e.g. My units) that no other class uses is deleted too,
 * so it doesn't linger on the Bookshelf. Lesson plans already written keep their words.
 */
export async function takeBookOff(
  pl: CurriculumPlacement,
  planner: { books: CurriculumBook[]; series: CurriculumSeries[] },
  label: string,
): Promise<string | null> {
  const { error } = await supabase.from('curriculum_placements').delete().eq('id', pl.id)
  if (error) return msg(error)
  logActivity('deleted', `Placement: ${label}`, { path: '/curriculum' })
  const book = planner.books.find(b => b.id === pl.book_id)
  const own = !!book && isOwnSeries(planner.series.find(s => s.id === book.series_id)?.name)
  if (!own) return null
  // Asked of the database: another class may have placed the same book since the page loaded.
  const { data: still, error: se } = await supabase.from('curriculum_placements').select('id').eq('book_id', pl.book_id).limit(1)
  if (se || (still || []).length) return null
  const { error: be } = await supabase.from('curriculum_books').delete().eq('id', pl.book_id)
  return be ? 'The book is off the plan. Its own units could not be tidied away; they are still on the Bookshelf.' : null
}

export async function setPacingWeeks(id: string, weeks: number, label: string): Promise<string | null> {
  const w = Math.max(0.5, Math.round((Number(weeks) || 0) * 2) / 2)
  const { error } = await supabase.from('curriculum_pacing').update({ weeks: w, updated_at: new Date().toISOString() }).eq('id', id)
  if (!error) logActivity('edited', `Pacing: ${label} · ${w} wk`, { key: id, path: PATH })
  return msg(error)
}

/** Moves one pacing row up or down among the placement's rows. */
export async function movePacing(rows: CurriculumPacing[], id: string, dir: -1 | 1): Promise<string | null> {
  const sorted = [...rows].sort((a, b) => a.sort_order - b.sort_order)
  const i = sorted.findIndex(r => r.id === id), j = i + dir
  if (i < 0 || j < 0 || j >= sorted.length) return null
  // Renumber everything so two rows never share an order.
  const next = sorted.map((r, k) => ({ id: r.id, sort_order: k + 1 }))
  const t = next[i].sort_order; next[i].sort_order = next[j].sort_order; next[j].sort_order = t
  const ids = [...next].sort((a, b) => a.sort_order - b.sort_order).map(r => r.id)
  const rpc = await tryRpc('curriculum_set_order', { p_table: 'curriculum_pacing', p_ids: ids })
  if (!rpc.missing) return rpc.error
  for (const r of next) {
    const { error } = await supabase.from('curriculum_pacing').update({ sort_order: r.sort_order }).eq('id', r.id)
    if (error) return error.message
  }
  return null
}

/** Drops a unit from the pacing: the class will not do it. The unit stays in the catalogue. */
export async function dropPacing(id: string, label: string): Promise<string | null> {
  const { error } = await supabase.from('curriculum_pacing').delete().eq('id', id)
  if (!error) logActivity('edited', `Pacing: dropped ${label}`, { path: PATH })
  return msg(error)
}

/** Takes several units out of a class's list at once (Keep a range). */
export async function dropPacingMany(ids: string[], label: string): Promise<string | null> {
  if (!ids.length) return null
  const { error } = await supabase.from('curriculum_pacing').delete().in('id', ids)
  if (!error) logActivity('edited', `Pacing: dropped ${ids.length} from ${label}`, { path: PATH })
  return msg(error)
}

/** Puts a unit (back) into the pacing at the end. `path`: the page it was done from, for the activity log. */
export async function addPacing(placementId: string, unit: CurriculumUnit, after: number, label: string, path = PATH): Promise<string | null> {
  const { error } = await supabase.from('curriculum_pacing').insert({ placement_id: placementId, unit_id: unit.id, sort_order: after + 1, weeks: unit.default_weeks || 2, owner: 'master' })
  if (!error) logActivity('edited', `Pacing: added ${label}`, { path })
  return msg(error)
}

/** Adds several units to the master at the end, in the order given, skipping any already there. */
export async function addPacingMany(placementId: string, units: CurriculumUnit[], existing: { unit_id: string; sort_order: number }[], label: string): Promise<string | null> {
  let order = existing.reduce((m, r) => Math.max(m, r.sort_order), 0)
  const have = new Set(existing.map(r => r.unit_id))
  const rows = units.filter(u => !have.has(u.id)).map(u => ({ placement_id: placementId, unit_id: u.id, sort_order: ++order, weeks: u.default_weeks || 2, owner: 'master' }))
  if (!rows.length) return null
  const { error } = await supabase.from('curriculum_pacing').insert(rows)
  if (!error) logActivity('edited', `Pacing: added ${rows.length} to ${label}`, { path: PATH })
  return msg(error)
}

/**
 * Puts units into a class's plan at their place in the book's order; rows already there keep their weeks and are renumbered if they moved.
 * Returns the rows it added and the rows it renumbered (for Undo), also when it stops part-way.
 */
export async function placeUnits(placementId: string, adding: CurriculumUnit[], existing: CurriculumPacing[], bookUnits: CurriculumUnit[], label: string): Promise<{ error: string | null; inserted: string[]; moved: string[] }> {
  const order = insertInBookOrder(existing.map(r => ({ id: r.id, unit_id: r.unit_id, sort_order: r.sort_order })), adding, bookUnits)
  const weeksOf = new Map(adding.map(u => [u.id, u.default_weeks || 2]))
  const fresh = order.filter(r => !r.id).map(r => ({ placement_id: placementId, unit_id: r.unit_id, sort_order: r.sort_order, weeks: weeksOf.get(r.unit_id) || 2, owner: 'master' }))
  if (!fresh.length) return { error: null, inserted: [], moved: [] }
  const { data, error } = await supabase.from('curriculum_pacing').insert(fresh).select('id, unit_id')
  if (error) return { error: error.message, inserted: [], moved: [] }
  const added = (data || []) as { id: string; unit_id: string }[]
  const inserted = added.map(r => r.id)
  const newId = new Map(added.map(r => [r.unit_id, r.id]))
  const moved = order.filter(r => r.id && existing.find(e => e.id === r.id)?.sort_order !== r.sort_order) as { id: string; unit_id: string; sort_order: number }[]
  const movedIds = moved.map(r => r.id)
  if (moved.length) {
    const ids = order.map(r => r.id || newId.get(r.unit_id)).filter((x): x is string => !!x)
    const rpc = await tryRpc('curriculum_set_order', { p_table: 'curriculum_pacing', p_ids: ids })
    if (rpc.missing) {
      for (const r of moved) {
        const { error: e } = await supabase.from('curriculum_pacing').update({ sort_order: r.sort_order }).eq('id', r.id)
        if (e) return { error: e.message, inserted, moved: movedIds }
      }
    } else if (rpc.error) return { error: rpc.error, inserted, moved: movedIds }
  }
  logActivity('edited', `Pacing: added ${fresh.length} to ${label}`, { path: PATH })
  return { error: null, inserted, moved: movedIds }
}

/** Gives a class a book with no units yet; the units are placed one by one afterwards. */
export async function assignBook(d: PlacementDraft, teacherId: string, label: string, units: CurriculumUnit[] = []): Promise<{ id: string | null; error: string | null }> {
  return createPlacement(d, units, teacherId, label)
}

export interface OwnBookDraft { title: string; kind: 'Novel study' | 'Reading' | 'Grammar' | 'Phonics' | 'Speaking' | 'Writing' | 'Other'; term: Term; parts: string }

/** A teacher's own book (a novel, a workbook): its series is the kind, its units are the parts, and it is assigned to the class. */
export async function addOwnBook(d: OwnBookDraft, at: { english_class: string; grade: number; academic_year: string }, teacherId: string, series: CurriculumSeries[], path = PATH): Promise<{ bookId: string | null; placementId: string | null; error: string | null }> {
  const title = d.title.trim()
  if (!title) return { bookId: null, placementId: null, error: 'Give the book a title' }
  const parts = parseParts(d.parts)
  if (!parts.length) return { bookId: null, placementId: null, error: 'Add at least one part, one per line' }
  let seriesId = series.find(s => s.name.trim().toLowerCase() === d.kind.toLowerCase())?.id || null
  if (!seriesId) {
    const strand: Strand = d.kind === 'Novel study' || d.kind === 'Reading' ? 'reading' : (d.kind.toLowerCase() as Strand)
    const s = await saveSeries(null, { name: d.kind, publisher: '', strand, color: d.kind === 'Novel study' ? 'plum' : 'slate', kind: 'sequence' })
    if (s.error || !s.id) return { bookId: null, placementId: null, error: s.error || 'Could not add the series' }
    seriesId = s.id
  }
  const b = await saveBook(null, { series_id: seriesId, level_number: '', title, status: 'confirmed', drive_folder_url: '', notes: '', created_by: teacherId }, title)
  if (b.error || !b.id) return { bookId: null, placementId: null, error: b.error || 'Could not add the book' }
  const rows = parts.map((t, i) => ({ book_id: b.id, sort_order: i + 1, title: t, default_weeks: 1, source: 'teacher' }))
  const { error: ue } = await supabase.from('curriculum_units').insert(rows)
  // A failure after the book exists takes it back out (its units go with it), so a retry does not leave a twin.
  const undo = async (error: string) => { await supabase.from('curriculum_books').delete().eq('id', b.id); return { bookId: null, placementId: null, error } }
  if (ue) return undo(ue.message)
  const p = await assignBook({ book_id: b.id, ...at, term: d.term }, teacherId, title)
  if (p.error) return undo(p.error)
  logActivity('created', `Added ${title} to ${at.english_class} G${at.grade}`, { path })
  return { bookId: b.id, placementId: p.id, error: null }
}

/** The day a book should be finished by, or none. */
export async function setAimDate(id: string, date: string | null, label: string): Promise<string | null> {
  const { error } = await supabase.from('curriculum_placements').update({ aim_date: date || null, updated_at: new Date().toISOString() }).eq('id', id)
  if (!error) logActivity('edited', `Class plan: ${label} ${date ? `aims to finish by ${date}` : 'has no aim date'}`, { key: id, path: PATH })
  return msg(error)
}

/** Writes several lengths at once (Fit to the term). */
export async function patchMasterRows(patches: { id: string; weeks: number }[], label: string): Promise<string | null> {
  if (!patches.length) return null
  const rpc = await tryRpc('curriculum_patch_pacing', { p_patches: pacingPatchesJson(patches) })
  if (!rpc.missing) { if (!rpc.error) logActivity('edited', `Pacing: ${label}`, { key: label, path: PATH }); return rpc.error }
  for (const pch of patches) {
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
    patch.weeks = Math.max(0.5, Math.round(pch.weeks * 2) / 2)
    const { error } = await supabase.from('curriculum_pacing').update(patch).eq('id', pch.id)
    if (error) return error.message
  }
  if (patches.length) logActivity('edited', `Pacing: ${label}`, { key: label, path: PATH })
  return null
}

/**
 * Undo on the Class plans: puts back only the rows a change wrote (see pacingUndo.ts). The rows are read fresh, then the
 * rows it added come off, rows it took off go back in with their old id, order, weeks and review, and rows it changed get
 * their old weeks, review and order. Rows it did not write keep what the database has now.
 */
export async function restorePacing(snap: PacingSnapshot, label: string): Promise<string | null> {
  if (!snap.placementIds.length || !snapshotTouches(snap)) return null
  const read = (cols: string) => supabase.from('curriculum_pacing').select(cols).in('placement_id', snap.placementIds).eq('owner', 'master')
  let r = await read(`${PACING_COLS}, review_weeks`)
  const hasReview = !missingReview(r.error?.message)
  if (!hasReview) r = await read(PACING_COLS)
  if (r.error) return r.error.message
  const now = ((r.data || []) as any[]).map(x => ({ ...x, weeks: Number(x.weeks), review_weeks: Number(x.review_weeks) || 0 })) as PacingRowLike[]
  const plan = pacingRestorePlan(snap, now)
  if (restoreIsEmpty(plan)) return null
  if (plan.remove.length) {
    const { error } = await supabase.from('curriculum_pacing').delete().in('id', plan.remove)
    if (error) return error.message
  }
  if (plan.insert.length) {
    const rows = plan.insert.map(x => ({ id: x.id, placement_id: x.placement_id, unit_id: x.unit_id, sort_order: x.sort_order, weeks: x.weeks, owner: 'master', ...(hasReview ? { review_weeks: Number(x.review_weeks) || 0 } : {}), ...(x.created_at ? { created_at: x.created_at } : {}) }))
    const { error } = await supabase.from('curriculum_pacing').insert(rows)
    if (error) return error.message
  }
  const at = new Date().toISOString()
  const results = await Promise.all(plan.patch.map(x => supabase.from('curriculum_pacing').update({ weeks: x.weeks, sort_order: x.sort_order, ...(hasReview ? { review_weeks: x.review_weeks } : {}), updated_at: at }).eq('id', x.id)))
  const err = results.find(x => x.error)?.error
  if (err) return err.message
  logActivity('edited', `Pacing: undid ${label}`, { path: PATH })
  return null
}

/**
 * The Undo toast after a saving change on the Class plans: `message` with an Undo that puts the snapshot back, then reloads.
 * One level: a later toast replaces this one, and its own snapshot is the rows after this change. `tone: 'error'` for a
 * change that stopped part-way (Undo puts back what it did). `busy` is on while Undo writes, so the page's buttons wait.
 */
export function offerPacingUndo(o: {
  message: string; snap: PacingSnapshot; label: string; ko: boolean
  showToast: (message: string, opts?: { tone?: 'error' | 'info'; action?: { label: string; onClick: () => void } }) => void
  reload: () => Promise<void>; busy?: (on: boolean) => void; tone?: 'error' | 'info'
}) {
  let used = false
  o.showToast(o.message, {
    tone: o.tone || 'info',
    action: {
      label: o.ko ? '되돌리기' : 'Undo',
      onClick: async () => {
        if (used) return
        used = true
        o.busy?.(true)
        try {
          const err = await restorePacing(o.snap, o.label)
          await o.reload()
          o.showToast(err ? (o.ko ? `되돌리지 못했습니다: ${err}` : `Could not undo: ${err}`) : (o.ko ? '되돌렸습니다' : 'Undone: the plan is back as it was'), { tone: err ? 'error' : 'info' })
        } finally { o.busy?.(false) }
      },
    },
  })
}

/** Copies a class and grade's placements and pacing to another grade, class or year, skipping any already there. */
export async function copyPlacements(from: { english_class: string; grade: number; academic_year: string }, to: { english_class: string; grade: number; academic_year: string }, placements: CurriculumPlacement[], pacing: CurriculumPacing[], teacherId: string): Promise<{ copied: number; error: string | null }> {
  const src = placements.filter(p => p.english_class === from.english_class && p.grade === from.grade && p.academic_year === from.academic_year && p.is_master)
  const existing = placements.filter(p => p.english_class === to.english_class && p.grade === to.grade && p.academic_year === to.academic_year && p.is_master)
  let copied = 0
  for (const p of src) {
    if (existing.some(e => e.book_id === p.book_id && e.term === p.term)) continue
    // Each copy in one transaction when the database has the function: a placement always comes with its rows.
    const rowsJson = pacing.filter(r => r.placement_id === p.id && r.owner === 'master').map(r => ({ unit_id: r.unit_id, sort_order: r.sort_order, weeks: r.weeks }))
    const rpc = await tryRpc('curriculum_create_placement', { p_book: p.book_id, p_class: to.english_class, p_grade: to.grade, p_year: to.academic_year, p_term: p.term, p_by: teacherId, p_rows: rowsJson })
    if (!rpc.missing) { if (rpc.error) return { copied, error: rpc.error }; copied += 1; continue }
    const { data, error } = await supabase.from('curriculum_placements').insert({ book_id: p.book_id, english_class: to.english_class, grade: to.grade, academic_year: to.academic_year, term: p.term, is_master: true, created_by: teacherId }).select('id').single()
    if (error) return { copied, error: error.message }
    const rows = pacing.filter(r => r.placement_id === p.id && r.owner === 'master').map(r => ({ placement_id: data.id, unit_id: r.unit_id, sort_order: r.sort_order, weeks: r.weeks, owner: 'master' }))
    if (rows.length) { const { error: e } = await supabase.from('curriculum_pacing').insert(rows); if (e) return { copied, error: e.message } }
    copied += 1
  }
  if (copied) logActivity('created', `Copied ${copied} placements from ${from.english_class} G${from.grade} ${from.academic_year} to ${to.english_class} G${to.grade} ${to.academic_year}`, { path: PATH })
  return { copied, error: null }
}


export const MY_UNITS = 'My units'

const stripWill = (t: string) => norm(t).replace(/^students will\s+/, '').replace(/\.$/, '')

/**
 * A teacher's own unit for a class: one book "My units" per class, grade and year; each unit is a unit of that
 * book with a pacing row at the end of the plan. Lines typed with it are saved as objectives (a failure there is silent).
 */
export async function addOwnUnit(
  d: { name: string; weeks: number; lines: string[] },
  at: { english_class: string; grade: number; academic_year: string; monthFirst: string },
  teacherId: string,
  planner: { placements: CurriculumPlacement[]; books: CurriculumBook[]; series: CurriculumSeries[]; pacing: CurriculumPacing[]; units: CurriculumUnit[]; semesters: SemesterLike[] },
  /** The page it was called from, for the activity log: Lesson Plans by default, Class plans passes '/curriculum'. */
  path = '/lesson-plans',
): Promise<{ unitId: string | null; placementId: string | null; error: string | null }> {
  const name = d.name.split(/\r?\n/)[0].trim()
  if (!name) return { unitId: null, placementId: null, error: 'Give the unit a name' }
  const weeks = Number(d.weeks) || 1
  const label = `${at.english_class} G${at.grade} · ${MY_UNITS}`
  const mine = planner.placements.find(p => p.is_master && p.english_class === at.english_class && p.grade === at.grade && p.academic_year === at.academic_year
    && planner.books.find(b => b.id === p.book_id)?.title === MY_UNITS)
  let unit: CurriculumUnit | null = null
  let placementId: string | null = null
  if (!mine) {
    // The whole year, so the teacher's units follow the class into either half.
    const term: Term = 'year'
    const r = await addOwnBook({ title: MY_UNITS, kind: 'Other', term, parts: name }, { english_class: at.english_class, grade: at.grade, academic_year: at.academic_year }, teacherId, planner.series, path)
    if (r.error || !r.bookId || !r.placementId) return { unitId: null, placementId: null, error: r.error || 'Could not add the book' }
    placementId = r.placementId
    const { data, error } = await supabase.from('curriculum_units').select('*').eq('book_id', r.bookId).eq('title', name).limit(1)
    const row = ((data || []) as CurriculumUnit[])[0]
    if (error || !row) return { unitId: null, placementId, error: error?.message || 'Could not find the new unit' }
    const { error: ue } = await supabase.from('curriculum_units').update({ default_weeks: weeks }).eq('id', row.id)
    if (ue) return { unitId: row.id, placementId, error: ue.message }
    unit = { ...row, default_weeks: weeks }
    const pe = await addPacing(placementId, unit, 0, label, path)
    if (pe) return { unitId: unit.id, placementId, error: pe }
  } else {
    placementId = mine.id
    const maxUnit = planner.units.filter(u => u.book_id === mine.book_id).reduce((m, u) => Math.max(m, u.sort_order), 0)
    const lastRow = planner.pacing.filter(r => r.placement_id === mine.id && r.owner === 'master').reduce((m, r) => Math.max(m, r.sort_order), 0)
    const s = await saveUnit(null, mine.book_id, { title: name, summary: '', default_weeks: weeks, skill_tags: [], ccss_codes: [], drive_folder_url: '' }, { after: maxUnit, label, strand: 'other', known: [] })
    if (s.error || !s.id) return { unitId: null, placementId, error: s.error || 'Could not add the unit' }
    unit = { id: s.id, book_id: mine.book_id, sort_order: maxUnit + 1, title: name, default_weeks: weeks } as CurriculumUnit
    const pe = await addPacing(placementId, unit, lastRow, label, path)
    if (pe) return { unitId: unit.id, placementId, error: pe }
    logActivity('created', `Added own unit ${name} to ${at.english_class} G${at.grade}`, { path })
  }
  const lines = d.lines.map(l => l.trim()).filter(Boolean)
  for (let i = 0; i < lines.length; i++) {
    try { await saveObjective(null, unit.id, lines[i], i, label) } catch { /* silent */ }
  }
  return { unitId: unit.id, placementId, error: null }
}

/**
 * Deletes one of a teacher's own units (a unit of a "My units" book): its plan rows, then the unit; when the book has
 * no units left, its placement and the book go too. Lesson plans already written keep their words (parent_calendar is
 * never touched). `deleteUnit` is not used: it refuses a unit that is on a plan, and an own unit always is.
 */
export async function deleteOwnUnit(
  unitId: string,
  placementId: string,
  planner: { pacing: CurriculumPacing[]; units: CurriculumUnit[]; placements: CurriculumPlacement[]; books: CurriculumBook[] },
  label: string,
): Promise<string | null> {
  const unit = planner.units.find(u => u.id === unitId)
  if (!unit) return 'That unit is not here any more. Reload the page.'
  const book = planner.books.find(b => b.id === unit.book_id)
  if (!book || book.title !== MY_UNITS) return 'Only your own units (My units) can be deleted here.'
  // Own units are only on their own book's placements, so every plan row of the unit goes.
  const { error: pe } = await supabase.from('curriculum_pacing').delete().eq('unit_id', unitId)
  if (pe) return pe.message
  const { error: ue } = await supabase.from('curriculum_units').delete().eq('id', unitId)
  if (ue) return ue.message
  logActivity('deleted', `Own unit: ${label}`, { path: PATH })
  // Asked of the database, not the page: another teacher of the class may have added a unit since it loaded.
  // The unit is gone by now; should tidying the empty book fail, it stays and is reused by the next + My own unit.
  const leftOver = 'The unit is deleted. The empty My units book could not be tidied away; it will be used again next time.'
  const { data: left, error: le } = await supabase.from('curriculum_units').select('id').eq('book_id', book.id).limit(1)
  if (le) return leftOver
  if (!(left || []).length) {
    const pl = planner.placements.find(p => p.id === placementId)
    if (pl && pl.book_id === book.id) {
      const { error } = await supabase.from('curriculum_placements').delete().eq('id', placementId)
      if (error) return leftOver
    }
    const { error } = await supabase.from('curriculum_books').delete().eq('id', book.id)
    if (error) return leftOver
  }
  return null
}

/**
 * Saves a written "Students will" line for a unit so it is offered again, unless the unit already has it. Never throws.
 * `fromFallback`: the unit has no saved bank and `existing` are its lessons' lines; those are saved first, in order,
 * so the first saved line does not hide them from every other teacher.
 */
export async function rememberLine(unitId: string, text: string, existing: { text: string }[], label: string, fromFallback = false): Promise<void> {
  const t = stripWill(text)
  if (!t || existing.some(e => stripWill(e.text) === t)) return
  try {
    if (fromFallback) for (let i = 0; i < existing.length; i++) await saveObjective(null, unitId, existing[i].text, i, label)
    await saveObjective(null, unitId, text, existing.length, label)
  } catch { /* silent */ }
}
