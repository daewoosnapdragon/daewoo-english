import { supabase } from '@/lib/supabase'
import { logActivity } from '@/lib/activity'
import { moduleRanges, TERM_LABEL } from '@/lib/curriculumPacing'
import type { CurriculumPlacement, Term } from '@/lib/curriculumPacing'

// ─── Books by class: approval ────────────────────────────────────
// Approving a class saves a snapshot of its row of books for the year (every
// grade). Later loads compare the snapshot with what is there now and list
// what changed. Equality is by grade, book, term and modules, never name or weeks.

export interface SnapshotItem { grade: number; book_id: string; term: Term; modules: string[]; name: string }
export interface ClassApproval {
  id: string; english_class: string; academic_year: string; snapshot: SnapshotItem[]
  approved_by: string | null; approved_by_name: string; approved_at: string
}

const TERM_ORDER: Record<Term, number> = { spring: 0, fall: 1, year: 2 }
const byOrder = (a: SnapshotItem, b: SnapshotItem) =>
  a.grade - b.grade || a.name.localeCompare(b.name) || TERM_ORDER[a.term] - TERM_ORDER[b.term]

/** The class's master placements for the year, one item per placement. */
export function classSnapshot(
  cls: string, year: string, placements: CurriculumPlacement[],
  modulesOf: (pl: CurriculumPlacement) => string[], nameOf: (bookId: string) => string,
): SnapshotItem[] {
  return placements
    .filter(p => p.is_master && p.english_class === cls && p.academic_year === year)
    .map(p => ({ grade: p.grade, book_id: p.book_id, term: p.term, modules: modulesOf(p), name: nameOf(p.book_id) }))
    .sort(byOrder)
}

const sameModules = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join()
const modText = (m: string[], ko: boolean) => (m.length ? moduleRanges(m) : ko ? '(없음)' : '(none)')

/** What changed between the approved snapshot and now, one line each, by grade. [] when nothing did. */
export function snapshotDiff(saved: SnapshotItem[], now: SnapshotItem[], ko: boolean): string[] {
  const out: { grade: number; text: string }[] = []
  const add = (grade: number, text: string) => out.push({ grade, text: `G${grade}: ${text}` })
  const termWord = (t: Term) => (ko ? TERM_LABEL[t].ko : t)
  let unS = saved.map((_, i) => i), unN = now.map((_, i) => i)
  const pairs: [SnapshotItem, SnapshotItem][] = []
  const pair = (match: (s: SnapshotItem, n: SnapshotItem) => boolean) => {
    for (const i of unS.slice()) {
      const j = unN.find(k => match(saved[i], now[k]))
      if (j === undefined) continue
      pairs.push([saved[i], now[j]]); unS = unS.filter(x => x !== i); unN = unN.filter(x => x !== j)
    }
  }
  pair((s, n) => s.grade === n.grade && s.book_id === n.book_id && s.term === n.term)
  pair((s, n) => s.grade === n.grade && s.book_id === n.book_id)
  for (const [s, n] of pairs) {
    if (s.term !== n.term) add(n.grade, `${n.name} ${termWord(s.term)} → ${termWord(n.term)}`)
    if (!sameModules(s.modules, n.modules)) add(n.grade, `${n.name} ${ko ? '모듈' : 'modules'} ${modText(s.modules, ko)} → ${modText(n.modules, ko)}`)
  }
  for (const j of unN) add(now[j].grade, `+ ${now[j].name} (${termWord(now[j].term)})`)
  for (const i of unS) add(saved[i].grade, `− ${saved[i].name} (${termWord(saved[i].term)})`)
  return out.sort((a, b) => a.grade - b.grade).map(x => x.text)
}

// ─── Storage ─────────────────────────────────────────────────────

const TABLE = 'curriculum_class_approvals'
const isMissing = (e: { code?: string; message?: string } | null | undefined) =>
  !!e && (e.code === '42P01' || e.code === 'PGRST205' || (/curriculum_class_approvals/.test(e.message || '') && /does not exist|could not find/i.test(e.message || '')))
const MISSING_MSG = 'Approvals need a one-time database update: run supabase/migration-curriculum-class-approvals.sql in the Supabase SQL Editor.'

export async function fetchApprovals(year: string): Promise<{ data: ClassApproval[]; missing: boolean; error: string | null }> {
  const { data, error } = await supabase.from(TABLE).select('*').eq('academic_year', year)
  if (isMissing(error)) return { data: [], missing: true, error: null }
  if (error) return { data: [], missing: false, error: error.message }
  return { data: (data || []) as ClassApproval[], missing: false, error: null }
}

export async function approveClass(cls: string, year: string, snapshot: SnapshotItem[], by: { id: string; name: string }): Promise<string | null> {
  const { error } = await supabase.from(TABLE).upsert(
    { english_class: cls, academic_year: year, snapshot, approved_by: by.id, approved_by_name: by.name, approved_at: new Date().toISOString() },
    { onConflict: 'english_class,academic_year' },
  )
  if (isMissing(error)) return MISSING_MSG
  if (error) return error.message
  logActivity('edited', `Approved ${cls} ${year}`, { path: '/curriculum' })
  return null
}

export async function unapproveClass(cls: string, year: string): Promise<string | null> {
  const { error } = await supabase.from(TABLE).delete().eq('english_class', cls).eq('academic_year', year)
  if (isMissing(error)) return MISSING_MSG
  if (error) return error.message
  logActivity('edited', `Unapproved ${cls} ${year}`, { path: '/curriculum' })
  return null
}
