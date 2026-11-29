'use client'

import { useState } from 'react'
import { useApp } from '@/lib/context'
import { shownBookName, splitUnitTitle } from '@/lib/curriculumCore'
import { masterRows, mondayOf, reviewOf, type CurriculumPacing, type CurriculumPlacement } from '@/lib/curriculumPacing'
import { dropPacingMany, offerPacingUndo, setReviewWeeks } from '@/lib/curriculumPlacementsData'
import { moduleGroups } from '@/lib/yearPlan'
import { setTap, clearTap } from '@/lib/classDriftData'
import { partNeedsUpdate } from '@/lib/dbUpdate'
import { unitBank } from '@/lib/planLinks'
import { standardInfo, standardTitle } from '@/lib/standardText'
import { dayLabel, type Anchor } from '@/lib/classDrift'
import type { Planner } from './usePlanner'
import { ExternalLink, Trash2, X } from 'lucide-react'

// The details of a unit (or an anthology's module) opened from its bar on the
// Class plans: what it covers, its lessons, objectives, standards and files,
// whether the class has finished it (read-only), and, for editors, the review
// after it and taking it off the plan. Objectives are the unit's own bank only.

const num = (n: number) => Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10)
const head = 'text-[length:calc(12px*var(--ts))] font-semibold text-ink-2 mb-1'
const body = 'text-[length:calc(12.5px*var(--ts))] text-ink-2'

export default function UnitPanel({ p, pl, rows, from, to, canEdit, ko, onClose, fail, weekSpan, anchor, tapsMissing, canTap = true, onTapsChanged }: {
  /** `rows`: the book's rows, their weeks as drawn and their review weeks as saved (the review buttons show the saved review). */
  p: Planner; pl: CurriculumPlacement; rows: CurriculumPacing[]; from: number; to: number; canEdit: boolean; ko: boolean
  onClose: () => void; fail: (e: string | null) => boolean
  /** The unit's first and last weeks in the Class plans header's numbering (Week 1 again in the fall); none when it is not drawn this year. */
  weekSpan?: { from: number; to: number; fromFall: boolean; toFall: boolean } | null
  /** Where the class is in this book (from Lesson Plans or a tap), when it is drawn this year. */
  anchor?: Anchor
  /** The taps table is not there yet: We're on this now shows the database-update note. */
  tapsMissing?: boolean
  /** This week is one of the year shown, so We're on this now can mark it. */
  canTap?: boolean
  /** Read the taps again after one is set or cleared. */
  onTapsChanged?: () => void
}) {
  const { sp, currentTeacher, showToast, confirmDialog } = useApp()
  const [busy, setBusy] = useState(false)
  const mine = rows.slice(from, to + 1)
  const first = mine[0], last = mine[mine.length - 1]
  const book = p.books.find(b => b.id === pl.book_id)
  const bookLabel = book ? shownBookName(book, p.series.find(s => s.id === book.series_id)) : '?'
  const label = `${bookLabel} · ${pl.english_class} G${pl.grade}`
  const done = new Set(p.done.filter(d => d.placement_id === pl.id).map(d => d.unit_id))
  if (!first) return null

  // Undo after a saving change: the book's rows as saved (never as drawn) before it, and the rows it wrote (taken off or changed); the toast's Undo puts only those back.
  const snap = (touched: { deleted?: string[]; patched?: string[] }) => ({ rows: masterRows(p.pacing, pl.id).map(r => ({ ...r })), placementIds: [pl.id], ...touched })
  const undo = (before: ReturnType<typeof snap>, message: string, what: string) => offerPacingUndo({ message, snap: before, label: `${what} · ${label}`, ko, showToast, reload: p.reload, busy: setBusy })
  /** `done`: the toast's words once it is off the plan. `ask`: a confirm first (the whole module). */
  const drop = async (ids: string[], what: string, done: string, ask?: { title: string; message: string }) => {
    if (busy) return
    if (ask && !(await confirmDialog({ ...ask, confirmLabel: ko ? '계획에서 빼기' : 'Take off the plan', cancelLabel: ko ? '취소' : 'Cancel' }))) return
    setBusy(true)
    const before = snap({ deleted: ids })
    if (!fail(await dropPacingMany(ids, `${what} · ${label}`))) { await p.reload(); onClose(); undo(before, done, what) }
    setBusy(false)
  }
  const review = async (wk: number) => {
    if (busy) return
    setBusy(true)
    const before = snap({ patched: [last.id] })
    if (!fail(await setReviewWeeks([{ id: last.id, review_weeks: wk }], label))) { await p.reload(); undo(before, ko ? `${bookLabel}: 복습 주를 저장했습니다` : `${bookLabel}: review weeks saved`, 'review weeks') }
    setBusy(false)
  }
  const dropBtn = (ids: string[], what: string, text: string, done: string, ask?: { title: string; message: string }) => (
    <button disabled={busy} onClick={() => drop(ids, what, done, ask)} className="inline-flex items-center gap-1 text-[length:calc(12px*var(--ts))] text-bad hover:underline disabled:opacity-40"><Trash2 size={12} />{text}</button>
  )
  // Where the class is: a tap from this panel's unit (a module's first story), and the note when the anchor is here.
  const tapUnitId = first.unit_id
  const anchorHere = !!anchor && mine.some(r => r.unit_id === anchor.unitId)
  const fmtDay = (iso: string) => dayLabel(iso, ko)
  const tapNow = async () => {
    if (busy || !currentTeacher) return
    setBusy(true)
    const t0 = new Date()
    const today = `${t0.getFullYear()}-${String(t0.getMonth() + 1).padStart(2, '0')}-${String(t0.getDate()).padStart(2, '0')}`
    if (!fail(await setTap(pl.id, tapUnitId, mondayOf(today), { id: currentTeacher.id, name: currentTeacher.name }, label))) onTapsChanged?.()
    setBusy(false)
  }
  const tapClear = async () => {
    if (busy) return
    setBusy(true)
    if (!fail(await clearTap(pl.id, label))) onTapsChanged?.()
    setBusy(false)
  }
  const tapArea = (anchorHere || canEdit) && (
    <div className="flex items-center gap-x-3 gap-y-1 flex-wrap">
      {canEdit && canTap && !tapsMissing && !(anchorHere && anchor?.source === 'tap' && anchor.unitId === tapUnitId) && (
        <button disabled={busy} onClick={tapNow} className="h-7 px-2.5 rounded border border-rule-2 text-ink-2 hover:text-ink text-[length:calc(12px*var(--ts))] disabled:opacity-40">{ko ? '지금 이 단원' : 'We’re on this now'}</button>
      )}
      {canEdit && tapsMissing && <span className={`${body} text-ink-3`}>{partNeedsUpdate({ en: 'Marking where the class is', ko: '진도 표시' }, { en: 'class plan anchors', ko: '진도 표시' }, ko)}</span>}
      {anchorHere && anchor && (
        <span className={`${body} text-ink-3`}>
          {anchor.source === 'plans'
            ? (ko ? `학습 계획에서 · ${fmtDay(anchor.monday)} 주` : `From Lesson Plans · week of ${fmtDay(anchor.monday)}`)
            : (ko ? `${anchor.setByName || ''} 표시 · ${fmtDay(anchor.setAt || anchor.monday)}` : `Set by ${anchor.setByName || '?'} · ${fmtDay(anchor.setAt || anchor.monday)}`)}
          {anchor.source === 'tap' && canEdit && !tapsMissing && <> · <button disabled={busy} onClick={tapClear} className="text-accent hover:underline disabled:opacity-40">{ko ? '지우기' : 'Clear'}</button></>}
        </span>
      )}
    </div>
  )
  const frame = (children: React.ReactNode) => <section aria-label={ko ? '단원 자세히' : 'Unit details'} className="border border-rule rounded bg-surface p-4 m-2">{children}</section>

  // As saved, never as drawn (a cut book may draw less of it).
  const now = reviewOf(last)
  const opt = (wk: number, text: string) => (
    <button key={wk} disabled={busy} onClick={() => review(wk)} aria-pressed={now === wk}
      className={`h-7 px-2.5 rounded border text-[length:calc(12px*var(--ts))] disabled:opacity-40 ${now === wk ? 'bg-ink text-paper border-ink' : 'border-rule-2 text-ink-2 hover:text-ink'}`}>{text}</button>
  )
  const reviewRow = (what: string) => canEdit && (
    <div className="flex items-center gap-x-4 gap-y-2 flex-wrap">
      <span className={`${body} text-ink`}>{ko ? `이 ${what} 뒤 복습:` : `Review after this ${what}:`}</span>
      <div className="flex gap-1.5">{opt(0, ko ? '없음' : 'None')}{opt(0.5, ko ? '½주' : '½')}{opt(1, ko ? '1주' : '1')}{opt(2, ko ? '2주' : '2')}</div>
    </div>
  )

  // An anthology's module: its stories, each of which can come off the plan.
  if (to > from) {
    const units = mine.map(r => p.units.find(u => u.id === r.unit_id))
    const g = moduleGroups(units.map(u => ({ title: u?.title || '', summary: u?.summary || '' })))[0]
    const name = g?.label || splitUnitTitle(units[0]?.title || '').name
    const wk = mine.reduce((a, r) => a + (Number(r.weeks) || 0), 0)
    return frame(<>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="m-0 text-[length:calc(15px*var(--ts))] font-semibold text-ink">{sp(name)}</p>
          <p className="m-0 text-[length:calc(12px*var(--ts))] text-ink-3">{bookLabel} · {mine.length} {ko ? '이야기' : 'stories'} · {num(wk)} {ko ? '주' : 'wk'}</p>
        </div>
        <button onClick={onClose} className="text-ink-3 hover:text-ink" aria-label={ko ? '닫기' : 'Close'}><X size={14} /></button>
      </div>
      <ul className="mt-3 divide-y divide-rule">
        {mine.map(r => {
          const u = p.units.find(x => x.id === r.unit_id)
          return (
            <li key={r.id} className={`py-1.5 flex items-center gap-3 ${body}`}>
              <span className="min-w-0 flex-1 truncate">{sp(u?.title || '?')}{done.has(r.unit_id) ? (ko ? ' · 완료' : ' · done') : ''}</span>
              <span className="text-ink-3 tabular-nums">{num(Number(r.weeks) || 0)} {ko ? '주' : 'wk'}</span>
              {canEdit && dropBtn([r.id], 'a story taken off', ko ? '계획에서 빼기' : 'Take off the plan', ko ? `${sp(u?.title || '?')}: 계획에서 뺐습니다` : `Took ${sp(u?.title || '?')} off the plan`)}
            </li>
          )
        })}
      </ul>
      {tapArea && <div className="mt-3">{tapArea}</div>}
      {canEdit && <div className="mt-4 pt-3 border-t border-rule flex items-center gap-x-4 gap-y-2 flex-wrap">{reviewRow(ko ? '모듈' : 'module')}<span className="flex-1" />{dropBtn(mine.map(r => r.id), 'a module taken off', ko ? '모듈 전체를 계획에서 빼기' : 'Take the whole module off the plan',
        ko ? `${sp(name)}: ${mine.length}개 이야기를 계획에서 뺐습니다` : `Took ${sp(name)} off the plan (${mine.length} ${mine.length === 1 ? 'story' : 'stories'})`,
        { title: ko ? `${sp(name)} 전체를 계획에서 뺄까요?` : `Take all of ${sp(name)} off the plan?`,
          message: ko ? `${mine.length}개 이야기가 ${pl.english_class} ${pl.grade}학년 계획에서 빠집니다. 교재에는 그대로 있고, 사이드바에서 다시 추가할 수 있습니다.` : `${mine.length} ${mine.length === 1 ? 'story comes' : 'stories come'} off ${pl.english_class} G${pl.grade}’s plan. They stay in the book, and you can add them again from the sidebar.` })}</div>}
    </>)
  }

  const unit = p.units.find(u => u.id === first.unit_id)
  if (!unit) return null
  const t = splitUnitTitle(unit.title)
  const lessons = p.lessons.filter(x => x.unit_id === unit.id).sort((a, b) => a.sort_order - b.sort_order)
  // The unit's objective bank only: never lessons' objectives, which for some books came from teachers' plans.
  const bank = unitBank(p.objectives.filter(o => o.unit_id === unit.id), [])
  const ids = new Set(lessons.map(x => x.id))
  const files = p.resources.filter(r => (r.unit_id === unit.id || (r.lesson_id && ids.has(r.lesson_id))) && !!r.url)
  const codes = Array.from(new Set([...bank.flatMap(o => o.ccss), ...unit.ccss_codes]))
  const isDone = done.has(unit.id)
  /** "weeks 3–5 of the term"; a unit running from spring into fall names both. */
  const weekText = (w: { from: number; to: number; fromFall: boolean; toFall: boolean }) => {
    if (w.fromFall !== w.toFall) return ko ? `봄 ${w.from}주차–가을 ${w.to}주차` : `spring week ${w.from} – fall week ${w.to}`
    if (w.from === w.to) return ko ? `${w.from}주차` : `week ${w.from} of the term`
    return ko ? `${w.from}–${w.to}주차` : `weeks ${w.from}–${w.to} of the term`
  }
  return frame(<>
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1">
        <p className="m-0 text-[length:calc(15px*var(--ts))] font-semibold text-ink">{sp(t.name)}</p>
        <p className="m-0 text-[length:calc(12px*var(--ts))] text-ink-3">
          {bookLabel}{t.badge ? ` · ${t.badge}` : ''} · {lessons.length} {ko ? '차시' : lessons.length === 1 ? 'lesson' : 'lessons'} · {num(Number(first.weeks) || 0)} {ko ? '주' : 'wk'}
          {weekSpan ? ` · ${weekText(weekSpan)}` : ''}
          {isDone ? (ko ? ' · 완료' : ' · done') : ''}
        </p>
      </div>
      <button onClick={onClose} className="text-ink-3 hover:text-ink" aria-label={ko ? '닫기' : 'Close'}><X size={14} /></button>
    </div>
    {unit.summary && <p className={`mt-2 leading-snug whitespace-pre-line ${body}`}>{sp(unit.summary)}</p>}
    <div className="mt-3 grid gap-4 md:grid-cols-2">
      <div>
        <p className={head}>{ko ? '학습 목표' : 'Objectives'}</p>
        {bank.length > 0
          ? <ul className="space-y-1">{bank.map(o => <li key={o.text} className={body}><span className="italic text-ink-3">Students will</span> {sp(o.text)}</li>)}</ul>
          : <p className={`${body} text-ink-3`}>{ko ? '이 단원의 학습 목표는 아직 없습니다.' : 'Objectives for this unit are not written yet.'}</p>}
      </div>
      {lessons.length > 0 && (
        <div>
          <p className={head}>{ko ? '차시' : 'Lessons'}</p>
          <ol className={`space-y-0.5 ${body}`}>{lessons.map((x, i) => <li key={x.id}>{i + 1}. {sp(x.title)}</li>)}</ol>
        </div>
      )}
    </div>
    {codes.length > 0 && (
      <div className="mt-3 flex flex-wrap gap-1">{codes.map(c => { const s = standardInfo(c); return <span key={c} title={standardTitle(c)} className="text-[length:calc(11.5px*var(--ts))] px-1.5 py-0.5 rounded border border-rule text-ink-2 cursor-help">{s.code}{s.plain ? ` · ${s.plain}` : ''}</span> })}</div>
    )}
    {files.length > 0 && (
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1">{files.map(f => <li key={f.id}><a href={f.url} target="_blank" rel="noreferrer" className="text-[length:calc(12.5px*var(--ts))] text-accent inline-flex items-center gap-1 hover:underline"><ExternalLink size={11} />{f.name || (ko ? '파일' : 'File')}</a></li>)}</ul>
    )}
    {tapArea && <div className="mt-3">{tapArea}</div>}
    {canEdit && (
      <div className="mt-4 pt-3 border-t border-rule flex items-center gap-x-4 gap-y-2 flex-wrap">
        {reviewRow(ko ? '단원' : 'unit')}
        <span className="flex-1" />
        {dropBtn([first.id], 'a unit taken off', ko ? '계획에서 빼기' : 'Take off the plan', ko ? `${sp(t.name)}: 계획에서 뺐습니다` : `Took ${sp(t.name)} off the plan`)}
      </div>
    )}
  </>)
}
