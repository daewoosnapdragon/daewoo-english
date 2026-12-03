// Earlier versions of a comment. The database keeps them (a trigger on
// comments, supabase/migration-comment-history.sql); this file reads them
// and decides which to show.

import { supabase } from '@/lib/supabase'

export type ReportType = 'report_card' | 'progress_report'

export interface CommentVersion {
  id: string
  text: string
  is_skipped: boolean
  written_by: string | null
  written_at: string | null
  replaced_by: string | null
  replaced_at: string
  change: 'edited' | 'deleted' | 'put_back' | string
}

/**
 * The versions worth listing, newest first: not empty, not the text already
 * in the box, and each text once (the newest copy of it).
 */
export function versionsToShow(rows: CommentVersion[], current: string): CommentVersion[] {
  const now = current.trim()
  const seen = new Set<string>()
  return [...rows]
    .sort((a, b) => (a.replaced_at < b.replaced_at ? 1 : a.replaced_at > b.replaced_at ? -1 : 0))
    .filter(v => {
      const t = (v.text || '').trim()
      if (!t || t === now || seen.has(t)) return false
      seen.add(t)
      return true
    })
}

/** "3 Dec, 10:22" in the viewer's time, with the year when it is not this year. */
export function versionWhen(iso: string | null, now = new Date()): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  const opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }
  if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric'
  return d.toLocaleString('en-GB', opts)
}

export const isMissingTable = (e: any) => e?.code === '42P01' || e?.code === 'PGRST205' || /comment_history/.test(e?.message || '')

// ─── Supabase ──────────────────────────────────────────────────────

export async function loadCommentVersions(studentId: string, semesterId: string, reportType: ReportType): Promise<{ rows: CommentVersion[]; missing: boolean; error: string | null }> {
  const { data, error } = await supabase.from('comment_history')
    .select('id, text, is_skipped, written_by, written_at, replaced_by, replaced_at, change')
    .eq('student_id', studentId).eq('semester_id', semesterId).eq('report_type', reportType)
    .order('replaced_at', { ascending: false }).limit(100)
  if (error) return { rows: [], missing: isMissingTable(error), error: error.message }
  return { rows: (data as CommentVersion[]) || [], missing: false, error: null }
}

/**
 * Before an earlier version goes back in the box, keep what is there now,
 * so putting back the wrong one can be undone too. The trigger skips text
 * saved by the same teacher a minute ago, so this does not rely on it.
 */
export async function keepBeforePutBack(p: { studentId: string; semesterId: string; reportType: ReportType; text: string; teacherId: string | null }): Promise<boolean> {
  if (!p.text.trim()) return true
  const { error } = await supabase.from('comment_history').insert({
    student_id: p.studentId, semester_id: p.semesterId, report_type: p.reportType, text: p.text,
    written_by: p.teacherId, written_at: new Date().toISOString(), replaced_by: p.teacherId, change: 'put_back',
  })
  return !error
}
