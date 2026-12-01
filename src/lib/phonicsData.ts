import { supabase } from '@/lib/supabase'
import { fetchAll } from '@/lib/fetchAll'
import { logActivity } from '@/lib/activity'
import { PHONICS_CONTENT_VERSION, isMiss, type CarriedSheet, type PhonicsCheckRow, type PhonicsMark } from '@/lib/phonics'

// ─── Phonics checks: reads and writes ────────────────────────────
// The table is supabase/migrations/20261110_phonics_checks.sql. Rows come
// back newest first.

export async function loadPhonicsChecks(studentIds: string[]): Promise<PhonicsCheckRow[]> {
  if (studentIds.length === 0) return []
  const { data } = await fetchAll<PhonicsCheckRow>((from, to) =>
    supabase.from('phonics_checks').select('*').in('student_id', studentIds)
      .order('date', { ascending: false }).order('created_at', { ascending: false }).order('id').range(from, to))
  return (data || []).map(normalize)
}

/**
 * Every check in the school, for the whole-grade and all-grades comparisons.
 * One read rather than an id list: a school's worth of ids does not fit in
 * a request URL.
 */
export async function loadAllPhonicsChecks(): Promise<PhonicsCheckRow[]> {
  const { data } = await fetchAll<PhonicsCheckRow>((from, to) =>
    supabase.from('phonics_checks').select('*')
      .order('date', { ascending: false }).order('created_at', { ascending: false }).order('id').range(from, to))
  return (data || []).map(normalize)
}

export async function loadStudentPhonicsChecks(studentId: string): Promise<PhonicsCheckRow[]> {
  return loadPhonicsChecks([studentId])
}

export interface PhonicsCheckInput {
  student_id: string
  date: string
  assessed_by: string | null
  skills: string[]
  results: Record<string, Record<string, PhonicsMark>>
  heard: Record<string, Record<string, string>>
  observations: Record<string, string[]>
  notes: string
  /** Only on a recheck of Missed before. */
  carried?: Record<string, CarriedSheet>
}

// Until supabase/migrations/20261119_phonics_recheck_carried.sql has run,
// the table has no `carried` column: save without it rather than fail.
const noCarriedColumn = (msg: string) => /carried/.test(msg) && /column|schema/i.test(msg)

/** Inserts a new check, or replaces the contents of `id` when editing. */
export async function savePhonicsCheck(input: PhonicsCheckInput, id?: string, studentName = ''): Promise<{ id: string | null; error: string | null }> {
  // Only the sheets in the sitting are kept; marks on a sheet the teacher
  // un-ticked before saving are dropped, and so is a sheet with nothing
  // marked (not started is not a 0). What was heard is kept only for words
  // still marked as errors.
  const skills = input.skills.filter(s => Object.keys(input.results[s] || {}).length > 0)
  const results: PhonicsCheckInput['results'] = {}
  const heard: PhonicsCheckInput['heard'] = {}
  const observations: PhonicsCheckInput['observations'] = {}
  skills.forEach(s => {
    results[s] = input.results[s] || {}
    const h: Record<string, string> = {}
    Object.entries(input.heard[s] || {}).forEach(([w, said]) => { if (isMiss(results[s][w]) && said.trim()) h[w] = said.trim() })
    heard[s] = h
    observations[s] = input.observations[s] || []
  })
  const { carried: carriedIn, ...rest } = input
  const carried = Object.fromEntries(Object.entries(carriedIn || {}).filter(([s]) => skills.includes(s)))
  const row: Record<string, unknown> = { ...rest, skills, results, heard, observations, content_version: PHONICS_CONTENT_VERSION }
  if (Object.keys(carried).length) row.carried = carried
  const what = `Phonics check: ${studentName} · ${skills.length} ${skills.length === 1 ? 'sheet' : 'sheets'}`
  const write = (r: Record<string, unknown>) => id
    ? supabase.from('phonics_checks').update({ ...r, updated_at: new Date().toISOString() }).eq('id', id).select('id').single()
    : supabase.from('phonics_checks').insert(r).select('id').single()
  let { data, error } = await write(row)
  if (error && 'carried' in row && noCarriedColumn(error.message)) {
    const { carried: _drop, ...withoutCarried } = row
    ;({ data, error } = await write(withoutCarried))
  }
  if (error) return { id: null, error: error.message }
  if (id) {
    logActivity('edited', what, { path: '/reading' })
    return { id, error: null }
  }
  logActivity('saved', what, { path: '/reading' })
  return { id: data?.id || null, error: null }
}

export async function deletePhonicsCheck(id: string, studentName = ''): Promise<string | null> {
  const { error } = await supabase.from('phonics_checks').delete().eq('id', id)
  if (error) return error.message
  logActivity('deleted', `Phonics check: ${studentName}`, { path: '/reading' })
  return null
}

/** For a check keyed in under the wrong student: the whole sitting moves, marks and all. */
export async function movePhonicsCheck(id: string, toStudentId: string, fromName = '', toName = ''): Promise<string | null> {
  const { error } = await supabase.from('phonics_checks').update({ student_id: toStudentId, updated_at: new Date().toISOString() }).eq('id', id)
  if (error) return error.message
  logActivity('edited', `Phonics check moved: ${fromName} → ${toName}`, { path: '/reading' })
  return null
}

function normalize(r: any): PhonicsCheckRow {
  const obj = (v: any) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {})
  return {
    ...r,
    skills: Array.isArray(r.skills) ? r.skills : [],
    results: obj(r.results),
    heard: obj(r.heard),
    observations: obj(r.observations),
    notes: r.notes || '',
    content_version: r.content_version || '',
    carried: obj(r.carried),
  }
}
