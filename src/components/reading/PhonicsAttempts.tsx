'use client'

import { useState } from 'react'
import type { Student, Teacher } from '@/types'
import { getDisplayName } from '@/lib/utils'
import { phonicsSkill, phonicsBand, scoreCheck, scoreText, sortChecksAsc, type PhonicsCheckRow } from '@/lib/phonics'
import { BAND_CHIP, fmtLong } from '@/components/reading/phonicsTones'
import { ArrowRightLeft, Pencil, Trash2, X } from 'lucide-react'
import Overlay from '@/components/ui/Overlay'

type Lang = 'en' | 'ko'

// ─── Every sitting, one a row, to fix ────────────────────────────
// Under a student's progress grid and on the check screen. Each saved check
// can be edited, moved to the student it really belongs to (keyed in under
// the wrong name), or deleted after a confirm that names what goes.

/** "Short a 18/20 · Digraphs 15/20": what a check holds, for rows and confirms. */
export function checkSummary(c: PhonicsCheckRow, lang: Lang): string {
  return scoreCheck(c).map(s => `${lang === 'ko' ? phonicsSkill(s.skill)?.label_ko : phonicsSkill(s.skill)?.short} ${scoreText(s)}`).join(' · ')
}

export function AttemptList({ checks, teachers, lang, onEdit, onMove, onDelete }: {
  checks: PhonicsCheckRow[]; teachers: Teacher[]; lang: Lang
  onEdit: (c: PhonicsCheckRow) => void; onMove: (c: PhonicsCheckRow) => void; onDelete: (c: PhonicsCheckRow) => void
}) {
  const newestFirst = sortChecksAsc(checks).reverse()
  const who = (id: string | null) => teachers.find(t => t.id === id)?.name || null
  const btn = 'h-8 max-sm:h-10 px-2.5 rounded border text-[length:calc(12px*var(--ts))] inline-flex items-center gap-1.5'
  return (
    <ul className="border border-rule-2 rounded-md divide-y divide-rule bg-surface">
      {newestFirst.map((c, i) => {
        const by = who(c.assessed_by)
        return (
          <li key={c.id} className="px-3 py-2.5 flex items-start gap-3 flex-wrap">
            <div className="min-w-0 flex-1">
              <p className="text-[length:calc(13px*var(--ts))] text-ink font-semibold">
                {fmtLong(c.date, lang)}
                {i === 0 && <span className="ml-2 text-[length:calc(11.5px*var(--ts))] font-normal text-ink-3">{lang === 'ko' ? '최근' : 'latest'}</span>}
                {by && <span className="ml-2 text-[length:calc(11.5px*var(--ts))] font-normal text-ink-3">{lang === 'ko' ? `입력: ${by}` : `entered by ${by}`}</span>}
              </p>
              <div className="flex flex-wrap gap-1 mt-1">
                {scoreCheck(c).map(s => (
                  <span key={s.skill} className={`px-1.5 py-0.5 rounded border text-[length:calc(11.5px*var(--ts))] tabular-nums ${BAND_CHIP[phonicsBand(s)]}`}>{phonicsSkill(s.skill)?.short} {scoreText(s)}</span>
                ))}
              </div>
              {c.notes && <p className="text-[length:calc(12px*var(--ts))] text-ink-3 italic mt-1 truncate">“{c.notes}”</p>}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button onClick={() => onEdit(c)} className={`${btn} border-rule-2 text-ink-2 hover:text-ink`}><Pencil size={12} /> {lang === 'ko' ? '수정' : 'Edit'}</button>
              <button onClick={() => onMove(c)} className={`${btn} border-rule-2 text-ink-2 hover:text-ink`} title={lang === 'ko' ? '다른 학생에게 잘못 입력했다면 옮기세요' : 'Keyed in under the wrong student? Move it to the right one.'}><ArrowRightLeft size={12} /> {lang === 'ko' ? '다른 학생으로' : 'Wrong student'}</button>
              <button onClick={() => onDelete(c)} className={`${btn} border-bad/40 text-bad hover:bg-bad/10`}><Trash2 size={12} /> {lang === 'ko' ? '삭제' : 'Delete'}</button>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

/** Pick the student a check really belongs to. Resolves through onMove; the caller confirms nothing more. */
export function MoveCheckDialog({ check, from, students, lang, onClose, onMove }: {
  check: PhonicsCheckRow; from: Student; students: Student[]; lang: Lang
  onClose: () => void; onMove: (to: Student) => Promise<void>
}) {
  const [to, setTo] = useState<Student | null>(null)
  const [busy, setBusy] = useState(false)
  const others = students.filter(s => s.id !== from.id)
  return (
    <Overlay><div className="fixed inset-0 z-[100] bg-black/30 flex items-center justify-center p-6" onClick={onClose}>
      <div className="bg-surface border border-rule-2 rounded-lg shadow-xl w-full max-w-md max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="px-5 py-3.5 border-b border-rule-2 flex items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-[length:calc(20px*var(--ts))] leading-tight text-ink">{lang === 'ko' ? '다른 학생으로 옮기기' : 'Move to the right student'}</h3>
            <p className="text-[length:calc(12.5px*var(--ts))] text-ink-2 mt-1">
              {lang === 'ko'
                ? `${from.english_name}의 ${fmtLong(check.date, lang)} 점검 (${checkSummary(check, lang)}). 표시한 단어가 모두 함께 옮겨집니다.`
                : `${from.english_name}’s check from ${fmtLong(check.date, lang)} (${checkSummary(check, lang)}). Every word marked moves with it.`}
            </p>
          </div>
          <button onClick={onClose} aria-label="Close" className="w-7 h-7 rounded hover:bg-paper-2 flex items-center justify-center text-ink-3 hover:text-ink"><X size={15} /></button>
        </div>
        <p className="eyebrow px-5 pt-3">{lang === 'ko' ? '누구의 점검인가요?' : 'Whose check is it?'}</p>
        <ul className="overflow-y-auto px-3 py-2 grid grid-cols-2 gap-1">
          {others.map(s => (
            <li key={s.id}>
              <button onClick={() => setTo(s)} aria-pressed={to?.id === s.id}
                className={`w-full text-left px-2.5 py-1.5 rounded border text-[length:calc(12.5px*var(--ts))] ${to?.id === s.id ? 'border-ink bg-paper-2 text-ink font-semibold' : 'border-rule text-ink-2 hover:border-ink-3'}`}>
                <span className="block truncate">{getDisplayName(s)}</span>
                <span className="block ko-name text-[length:calc(11.5px*var(--ts))] text-ink-3 truncate">{s.korean_name}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="px-5 py-3 border-t border-rule-2 flex items-center justify-end gap-2">
          <button onClick={onClose} className="h-9 px-3 rounded border border-rule-2 text-[length:calc(13px*var(--ts))] text-ink-2 hover:text-ink">{lang === 'ko' ? '취소' : 'Cancel'}</button>
          <button disabled={!to || busy} onClick={async () => { if (!to) return; setBusy(true); await onMove(to); setBusy(false) }}
            className="h-9 px-4 rounded bg-accent text-white text-[length:calc(13px*var(--ts))] font-semibold hover:bg-accent-hover disabled:opacity-40">
            {to ? (lang === 'ko' ? `${to.english_name}에게 옮기기` : `Move to ${to.english_name}`) : (lang === 'ko' ? '학생을 고르세요' : 'Pick a student')}
          </button>
        </div>
      </div>
    </div></Overlay>
  )
}
