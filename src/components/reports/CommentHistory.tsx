'use client'

// "Earlier versions" under a comment box: the text the comment had before it
// was changed, newest first, each with "Put this back". The versions are kept
// by the database (supabase/migration-comment-history.sql).

import { useEffect, useState } from 'react'
import { loadCommentVersions, versionsToShow, versionWhen, type CommentVersion, type ReportType } from '@/lib/commentHistory'
import { loadTeachers } from '@/lib/classTeacherData'
import { partNeedsUpdate } from '@/lib/dbUpdate'

export function EarlierVersionsButton({ open, onToggle, ko = false }: { open: boolean; onToggle: () => void; ko?: boolean }) {
  return (
    <button type="button" onClick={onToggle} aria-expanded={open}
      className="text-[length:calc(12px*var(--ts))] font-semibold text-accent underline underline-offset-[3px] hover:text-accent-hover py-1">
      {open ? (ko ? '이전 버전 닫기' : 'Hide earlier versions') : (ko ? '이전 버전' : 'Earlier versions')}
    </button>
  )
}

export default function CommentHistory({ studentId, semesterId, reportType, current, canEdit, onPutBack, ko = false }: {
  studentId: string
  semesterId: string
  reportType: ReportType
  /** The text in the box now; a version with the same text is not listed. */
  current: string
  canEdit: boolean
  /** Put the version's text in the box and save it. Resolves true when it saved. */
  onPutBack: (text: string) => Promise<boolean>
  ko?: boolean
}) {
  const [rows, setRows] = useState<CommentVersion[] | null>(null)
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [names, setNames] = useState<Record<string, string>>({})
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let live = true
    setRows(null)
    Promise.all([loadCommentVersions(studentId, semesterId, reportType), loadTeachers()]).then(([res, teachers]) => {
      if (!live) return
      setRows(res.rows); setMissing(res.missing); setError(res.missing ? null : res.error)
      setNames(Object.fromEntries(teachers.map(t => [t.id, t.name])))
    })
    return () => { live = false }
  }, [studentId, semesterId, reportType, reload])

  const shown = rows ? versionsToShow(rows, current) : []
  const small = 'text-[length:calc(11.5px*var(--ts))]'

  const putBack = async (v: CommentVersion) => {
    setBusy(v.id)
    const ok = await onPutBack(v.text)
    setBusy(null)
    if (ok) setReload(n => n + 1)
  }

  return (
    <div className="print:hidden mt-3 rounded-lg border border-rule-2 bg-paper-2 p-3 space-y-2.5">
      <p className={`${small} text-ink-3`}>
        {ko
          ? '이 코멘트가 바뀌거나 지워지기 전의 내용입니다. 최근 것이 위에 있습니다.'
          : 'What this comment said before it was changed or deleted, newest first.'}
      </p>
      {rows === null ? (
        <p className={`${small} text-ink-3`}>{ko ? '불러오는 중…' : 'Loading…'}</p>
      ) : missing ? (
        <p className={`${small} text-warn`}>{partNeedsUpdate({ en: 'Earlier versions', ko: '이전 버전' }, { en: 'comment history', ko: '코멘트 기록' }, ko)}</p>
      ) : error ? (
        <p className={`${small} text-warn`}>{ko ? `불러오지 못했습니다: ${error}` : `Could not load them: ${error}`}</p>
      ) : shown.length === 0 ? (
        <p className={`${small} text-ink-3`}>{ko ? '아직 이전 버전이 없습니다.' : 'No earlier versions yet.'}</p>
      ) : (
        <ul className="space-y-2">
          {shown.map(v => {
            const who = v.written_by ? names[v.written_by] : ''
            const by = v.replaced_by ? names[v.replaced_by] : ''
            const long = v.text.length > 240
            const open = !!expanded[v.id]
            return (
              <li key={v.id} className="rounded-md border border-rule-2 bg-white p-2.5">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <p className={`${small} text-ink-3`}>
                    <span className="font-semibold text-ink">{ko ? '저장' : 'Saved'} {versionWhen(v.written_at) || '—'}{who ? ` · ${who}` : ''}</span>
                    {' · '}
                    {v.change === 'deleted'
                      ? (ko ? `${versionWhen(v.replaced_at)}에 삭제됨` : `deleted ${versionWhen(v.replaced_at)}`)
                      : (ko ? `${versionWhen(v.replaced_at)}에 바뀜${by ? ` (${by})` : ''}` : `replaced ${versionWhen(v.replaced_at)}${by ? ` by ${by}` : ''}`)}
                  </p>
                  {canEdit && (
                    <button type="button" onClick={() => putBack(v)} disabled={busy !== null}
                      className={`${small} px-2.5 py-1 rounded-md font-medium border border-accent/40 text-accent bg-white hover:border-accent disabled:opacity-40`}>
                      {busy === v.id ? (ko ? '되돌리는 중…' : 'Putting back…') : (ko ? '이 버전으로 되돌리기' : 'Put this back')}
                    </button>
                  )}
                </div>
                <p className={`mt-1.5 text-[length:calc(12.5px*var(--ts))] text-ink whitespace-pre-wrap leading-relaxed ${long && !open ? 'line-clamp-4' : ''}`}>{v.text}</p>
                {long && (
                  <button type="button" onClick={() => setExpanded(p => ({ ...p, [v.id]: !open }))} className={`${small} mt-1 text-accent underline underline-offset-[3px]`}>
                    {open ? (ko ? '접기' : 'Show less') : (ko ? '전체 보기' : 'Show all')}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
