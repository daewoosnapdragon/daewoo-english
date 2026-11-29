import { supabase } from '@/lib/supabase'
import { logActivity } from '@/lib/activity'
import type { ClassTap } from '@/lib/classDrift'

// ─── Class plans drift: stored taps ──────────────────────────────
// One "We're on this now" tap per placement: the unit and week the teacher
// said the class is in. Lesson plans can override it (see findAnchors).

const TABLE = 'curriculum_class_anchors'
const isMissing = (e: { code?: string; message?: string } | null | undefined) =>
  !!e && (e.code === '42P01' || e.code === 'PGRST205' || (/curriculum_class_anchors/.test(e.message || '') && /does not exist|could not find/i.test(e.message || '')))
const MISSING_MSG = 'Marking where the class is needs a database update: run supabase/migration-curriculum-class-anchors.sql.'

export async function fetchTaps(placementIds: string[]): Promise<{ data: ClassTap[]; missing: boolean; error: string | null }> {
  if (!placementIds.length) return { data: [], missing: false, error: null }
  const { data, error } = await supabase.from(TABLE).select('placement_id, unit_id, week_monday, set_by_name, set_at').in('placement_id', placementIds)
  if (isMissing(error)) return { data: [], missing: true, error: null }
  if (error) return { data: [], missing: false, error: error.message }
  return { data: (data || []) as ClassTap[], missing: false, error: null }
}

export async function setTap(placementId: string, unitId: string, weekMonday: string, by: { id: string; name: string }, label: string): Promise<string | null> {
  const { error } = await supabase.from(TABLE).upsert(
    { placement_id: placementId, unit_id: unitId, week_monday: weekMonday, set_by: by.id, set_by_name: by.name, set_at: new Date().toISOString() },
    { onConflict: 'placement_id' },
  )
  if (isMissing(error)) return MISSING_MSG
  if (error) return error.message
  logActivity('edited', `We're on ${label}`, { path: '/curriculum' })
  return null
}

export async function clearTap(placementId: string, label: string): Promise<string | null> {
  const { error } = await supabase.from(TABLE).delete().eq('placement_id', placementId)
  if (isMissing(error)) return MISSING_MSG
  if (error) return error.message
  logActivity('edited', `Cleared where the class is: ${label}`, { path: '/curriculum' })
  return null
}
