import { supabase } from '@/lib/supabase'
import { fetchAll } from '@/lib/fetchAll'
import { tryRpc } from '@/lib/curriculumRpc'
import { logActivity } from '@/lib/activity'
import { splitFollowers, splitShare, type BookPlan, type CatalogueEntry, type SplitPlan, type UpdateDb } from '@/lib/catalogueUpdate'
import { placeUnits } from '@/lib/curriculumPlacementsData'
import type { CurriculumUnit } from '@/lib/curriculumCore'
import type { CurriculumPacing } from '@/lib/curriculumPacing'

// Reads and writes for Update the books (BookUpdateView). The swaps run in the
// database functions from supabase/migration-curriculum-book-update.sql, one
// transaction per book; without that migration the page says so.

const PATH = '/curriculum#bookshelf'

/** Everything planBook and planSplit need. `missing` when the migration has not been run. */
export async function loadUpdateDb(): Promise<{ db: UpdateDb | null; missing: boolean; error: string | null }> {
  const [s, b, u, p, pc, r, l] = await Promise.all([
    fetchAll<any>((f, t) => supabase.from('curriculum_series').select('id, name').order('id').range(f, t)),
    fetchAll<any>((f, t) => supabase.from('curriculum_books').select('id, series_id, level_number, title, catalogue_version, status').order('id').range(f, t)),
    fetchAll<any>((f, t) => supabase.from('curriculum_units').select('id, book_id, title, sort_order').order('book_id').order('sort_order').order('id').range(f, t)),
    fetchAll<any>((f, t) => supabase.from('curriculum_placements').select('id, book_id, english_class, grade, academic_year, term, is_master').order('id').range(f, t)),
    fetchAll<any>((f, t) => supabase.from('curriculum_pacing').select('placement_id, unit_id, owner').order('id').range(f, t)),
    fetchAll<any>((f, t) => supabase.from('curriculum_resources').select('unit_id, lesson_id').order('id').range(f, t)),
    fetchAll<any>((f, t) => supabase.from('curriculum_lessons').select('id, unit_id').order('id').range(f, t)),
  ])
  if (b.error && /catalogue_version/.test(b.error.message)) return { db: null, missing: true, error: null }
  const error = s.error?.message || b.error?.message || u.error?.message || p.error?.message || pc.error?.message || r.error?.message || l.error?.message || null
  if (error) return { db: null, missing: false, error }
  return { db: { series: s.data, books: b.data, units: u.data, placements: p.data, pacing: pc.data, resources: r.data, lessons: l.data }, missing: false, error: null }
}

const nameOf = (e: CatalogueEntry) => `${e.book.series} ${e.book.level}`.trim()

/** Swaps one book's units for the catalogue's, moving classes onto the matches. `note`: the book is updated, but something after it was not. */
export async function replaceBook(entry: CatalogueEntry, plan: BookPlan): Promise<{ error: string | null; note: string | null }> {
  const { book } = entry
  const res = await tryRpc<string>('curriculum_replace_book', {
    p_series: { name: book.series, strand: book.strand, color: book.color, kind: book.kind },
    p_level: book.level, p_title: book.title || '', p_version: entry.version,
    p_units: book.units, p_map: plan.pairs, p_absorb: plan.absorbIds,
  })
  if (res.missing) return { error: 'The book update functions are not in the database yet (migration-curriculum-book-update.sql).', note: null }
  if (res.error) return { error: res.error, note: null }
  logActivity('edited', `Bookshelf: ${nameOf(entry)} updated from ${book.source} (${book.units.length} units${plan.unmatched.length ? `, ${plan.unmatched.length} old units without a match removed` : ''})`, { key: entry.key, path: PATH })
  return { error: null, note: await placeSplitFollowers(entry, plan) }
}

/**
 * After a book update: where one old unit became several (a lead and its followers, see splitFollowers), every class plan
 * that has the lead gets the followers right after it, and the lead's weeks are shared among them, so the plan keeps its length.
 * Returns a message when some plans could not be filled (the book itself is updated either way).
 */
async function placeSplitFollowers(entry: CatalogueEntry, plan: BookPlan): Promise<string | null> {
  const groups = splitFollowers(entry, plan)
  if (!groups.length || !plan.bookId) return null
  const { data: unitRows, error: ue } = await supabase.from('curriculum_units').select('*').eq('book_id', plan.bookId).order('sort_order')
  if (ue || !unitRows) return 'The book is updated, but its new parts could not be added to the class plans. Tick them on Class plans.'
  const bookUnits = unitRows as CurriculumUnit[]
  const byTitle = new Map(bookUnits.map(u => [u.title, u]))
  const unitAt = (i: number) => byTitle.get(entry.book.units[i]?.title)
  let failed = 0
  for (const g of groups) {
    const lead = unitAt(g.lead)
    const followers = g.followers.map(unitAt).filter((u): u is CurriculumUnit => !!u)
    if (!lead || !followers.length) continue
    const { data: leadRows } = await supabase.from('curriculum_pacing').select('*').eq('unit_id', lead.id).eq('owner', 'master')
    for (const lr of (leadRows || []) as CurriculumPacing[]) {
      const { data: rows, error: re } = await supabase.from('curriculum_pacing').select('*').eq('placement_id', lr.placement_id).eq('owner', 'master')
      if (re || !rows) { failed++; continue }
      const have = new Set((rows as CurriculumPacing[]).map(r => r.unit_id))
      const adding = followers.filter(u => !have.has(u.id))
      if (!adding.length) continue
      const r = await placeUnits(lr.placement_id, adding, rows as CurriculumPacing[], bookUnits, `${nameOf(entry)} · split parts`)
      if (r.error) { failed++; continue }
      // Each new part gets an even share; the lead keeps the rest, so the plan is as long as before.
      const share = splitShare(lr.weeks, adding.length + 1), now = new Date().toISOString()
      const { error: we } = await supabase.from('curriculum_pacing').update({ weeks: share, updated_at: now }).in('id', r.inserted)
      const { error: le } = await supabase.from('curriculum_pacing').update({ weeks: Math.max(0.5, (Number(lr.weeks) || 0) - share * adding.length), updated_at: now }).eq('id', lr.id)
      if (we || le) failed++
    }
  }
  return failed ? `The book is updated, but ${failed} class ${failed === 1 ? 'plan' : 'plans'} could not get all the new parts. Tick them on Class plans.` : null
}

/** Moves classes off the old single book onto its level books. */
export async function splitBook(seriesName: string, split: SplitPlan): Promise<string | null> {
  const res = await tryRpc<number>('curriculum_split_book', { p_old_book: split.oldBookId, p_map: split.pairs })
  if (res.missing) return 'The book update functions are not in the database yet (migration-curriculum-book-update.sql).'
  if (!res.error) logActivity('edited', `Bookshelf: ${seriesName} classes moved onto its level books (${split.classes.length} classes)`, { key: `${seriesName}|split`, path: PATH })
  return res.error
}
