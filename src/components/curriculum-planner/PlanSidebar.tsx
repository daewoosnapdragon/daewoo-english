'use client'

import { useEffect, useMemo, useState } from 'react'
import { GRADES } from '@/types'
import { bookName, bookTone, colorHex, splitUnitTitle, type CurriculumUnit } from '@/lib/curriculumCore'
import { TERM_LABEL, groupByModule, masterRows, type Term } from '@/lib/curriculumPacing'
import { addOwnBook, placeUnits, type OwnBookDraft } from '@/lib/curriculumPlacementsData'
import { useApp } from '@/lib/context'
import type { Planner } from './usePlanner'
import { ChevronDown, ChevronRight, Loader2, Plus } from 'lucide-react'

// ─── Class plans: the sidebar ────────────────────────────────────
// The books assigned to this class for the picked grade, each folding to its
// units in book order. Tick units and "Add to the plan" puts them on the
// class's plan (at their place in the book); units already there are crossed
// out. An anthology (Into Reading) lists its stories by module with a tick
// per module. "+ Add a book" makes a book of the teacher's own (a novel, a
// workbook) with its parts and assigns it to this class.

export const SIDEBAR_GRADE_KEY = 'classplan-sidebar-grade'
const TERM_TAG: Record<Term, { en: string; ko: string }> = { spring: { en: 'Spring', ko: '봄' }, fall: { en: 'Fall', ko: '가을' }, year: { en: 'Year', ko: '한 해' } }
const KINDS: OwnBookDraft['kind'][] = ['Novel study', 'Reading', 'Grammar', 'Phonics', 'Speaking', 'Writing', 'Other']
const field = 'h-8 px-2 bg-surface border border-rule-2 rounded text-[length:calc(12.5px*var(--ts))] text-ink w-full'

interface Props { p: Planner; cls: string; year: string; grade: number; onGrade: (g: number) => void; canEdit: boolean; ko: boolean; me: string; fail: (e: string | null) => boolean }

export default function PlanSidebar({ p, cls, year, grade, onGrade, canEdit, ko, me, fail }: Props) {
  const isAdmin = useApp().currentTeacher?.role === 'admin'
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  const [closed, setClosed] = useState<Set<string>>(new Set())   // placements folded; open by default
  const [busy, setBusy] = useState(false)
  const [adding, setAdding] = useState(false)
  const [target, setTarget] = useState<{ cls: string; grade: number; year: string } | null>(null)   // where the open form saves, fixed when it opened
  const [draft, setDraft] = useState<OwnBookDraft>({ title: '', kind: 'Novel study', term: 'spring', parts: '' })

  useEffect(() => { setTicked(new Set()) }, [cls, year, grade])
  useEffect(() => {
    if (target && (target.cls !== cls || target.year !== year)) { setAdding(false); setTarget(null); setDraft(d => ({ title: '', kind: d.kind, term: d.term, parts: '' })) }
  }, [cls, year, target])

  const pls = useMemo(() => p.placements.filter(x => x.english_class === cls && x.grade === grade && x.academic_year === year && x.is_master), [p.placements, cls, grade, year])
  const placedBy = (plId: string) => new Set(masterRows(p.pacing, plId).map(r => r.unit_id))
  const unitsOf = (bookId: string) => p.units.filter(u => u.book_id === bookId).sort((a, b) => a.sort_order - b.sort_order)

  const toggle = (id: string) => setTicked(t => { const n = new Set(t); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const setMany = (ids: string[], on: boolean) => setTicked(t => { const n = new Set(t); ids.forEach(id => on ? n.add(id) : n.delete(id)); return n })
  const fold = (id: string) => setClosed(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })

  const count = pls.reduce((n, pl) => { const have = placedBy(pl.id); return n + unitsOf(pl.book_id).filter(u => ticked.has(u.id) && !have.has(u.id)).length }, 0)

  const addToPlan = async () => {
    if (busy || !count) return
    setBusy(true)
    try {
      for (const pl of pls) {
        const bookUnits = unitsOf(pl.book_id), have = placedBy(pl.id)
        const toPlace = bookUnits.filter(u => ticked.has(u.id) && !have.has(u.id))
        if (!toPlace.length) continue
        const b = p.books.find(x => x.id === pl.book_id)
        const label = `${b ? bookName(b, p.series.find(s => s.id === b.series_id)) : '?'} · ${cls} G${grade}`
        if (fail(await placeUnits(pl.id, toPlace, masterRows(p.pacing, pl.id), bookUnits, label))) { await p.reload(); return }
      }
      await p.reload()
      setTicked(new Set())
    } finally { setBusy(false) }
  }

  const saveBook = async () => {
    if (busy || !target) return
    const tgt = target
    setBusy(true)
    try {
      const r = await addOwnBook(draft, { english_class: tgt.cls, grade: tgt.grade, academic_year: tgt.year }, me, p.series)
      if (fail(r.error)) return
      await p.reload()
      setDraft({ title: '', kind: draft.kind, term: draft.term, parts: '' })
      setAdding(false); setTarget(null)
      if (r.placementId) setClosed(s => { const n = new Set(s); n.delete(r.placementId!); return n })
    } finally { setBusy(false) }
  }

  const unitRow = (u: CurriculumUnit, placed: boolean, indent: boolean) => {
    const t = splitUnitTitle(u.title)
    return (
      <label key={u.id} className={`flex items-center gap-2 px-2 py-1 ${indent ? 'pl-6' : ''} ${placed || !canEdit ? 'opacity-50' : 'cursor-pointer hover:bg-paper'}`} title={placed ? (ko ? '이미 계획에 있습니다' : 'Already on the plan') : u.title}>
        <input type="checkbox" checked={placed || ticked.has(u.id)} disabled={placed || !canEdit} onChange={() => toggle(u.id)} />
        {t.badge.length <= 8 && t.badge ? <span className="text-[length:calc(11px*var(--ts))] text-ink-3 w-10 shrink-0">{t.badge}</span> : null}
        <span className={`text-[length:calc(12px*var(--ts))] text-ink truncate ${placed ? 'line-through' : ''}`}>{t.name}</span>
      </label>
    )
  }

  return (
    <aside aria-label={ko ? '계획 사이드바' : 'Plan sidebar'} className="w-[250px] shrink-0 border border-rule rounded bg-surface flex flex-col">
      <div role="group" aria-label={ko ? '학년' : 'Grade'} className="flex gap-1 p-2 border-b border-rule">
        {GRADES.map(g => <button key={g} onClick={() => onGrade(g)} aria-pressed={grade === g} className={`flex-1 h-7 rounded text-[length:calc(12px*var(--ts))] ${grade === g ? 'bg-ink text-paper' : 'border border-rule-2 text-ink-2 hover:text-ink'}`}>G{g}</button>)}
      </div>
      <div className="max-h-[70vh] overflow-y-auto">
        {pls.length === 0 && (
          <p className="m-0 p-3 text-[length:calc(12px*var(--ts))] text-ink-3">
            {ko ? `${grade}학년 교재가 아직 없습니다.` : `No books for G${grade} yet.`}
            {isAdmin && <>{' '}{ko ? '“반별 교재”에서 배정하세요.' : 'Assign them on Books by class.'}</>}
          </p>
        )}
        {pls.map(pl => {
          const b = p.books.find(x => x.id === pl.book_id)
          if (!b) return null
          const se = p.series.find(s => s.id === b.series_id)
          const tone = bookTone(se?.color)
          const us = unitsOf(b.id), have = placedBy(pl.id)
          const open = !closed.has(pl.id)
          const isAnth = se?.kind === 'anthology'
          return (
            <div key={pl.id} className="border-b border-rule last:border-b-0" style={{ borderLeft: `4px solid ${colorHex(se?.color || 'slate')}` }}>
              <button onClick={() => fold(pl.id)} aria-expanded={open} className="w-full flex items-center gap-1.5 px-2 py-1.5 text-left hover:bg-paper">
                {open ? <ChevronDown size={13} className="text-ink-3 shrink-0" /> : <ChevronRight size={13} className="text-ink-3 shrink-0" />}
                <span className="min-w-0 flex-1 truncate text-[length:calc(12.5px*var(--ts))] font-medium text-ink" title={bookName(b, se)}>{bookName(b, se)}</span>
                <span className="shrink-0 text-[length:calc(11px*var(--ts))] font-semibold px-1 rounded bg-paper-3 text-ink-2" style={{ color: tone.text }}>{ko ? TERM_TAG[pl.term].ko : TERM_TAG[pl.term].en}</span>
              </button>
              {open && (us.length === 0
                ? <p className="m-0 px-3 pb-2 text-[length:calc(11.5px*var(--ts))] text-ink-3">{ko ? '이 책에는 아직 단원이 없습니다.' : 'No units in this book yet.'}</p>
                : isAnth
                  ? groupByModule(us).map(g => {
                    const ids = g.units.filter(u => !have.has(u.id)).map(u => u.id)
                    const all = ids.length > 0 && ids.every(id => ticked.has(id)), some = ids.some(id => ticked.has(id))
                    return (
                      <div key={g.key}>
                        <label className={`flex items-center gap-2 px-2 py-1 bg-paper-2 ${ids.length && canEdit ? 'cursor-pointer' : 'opacity-50'}`}>
                          <input type="checkbox" checked={ids.length === 0 || all} disabled={!ids.length || !canEdit} ref={el => { if (el) el.indeterminate = some && !all }} onChange={() => setMany(ids, !all)} />
                          <span className="text-[length:calc(11.5px*var(--ts))] font-semibold text-ink truncate">{g.label}</span>
                          <span className="ml-auto text-[length:calc(11px*var(--ts))] text-ink-3">{g.units.length - ids.length}/{g.units.length}</span>
                        </label>
                        {g.units.map(u => unitRow(u, have.has(u.id), true))}
                      </div>
                    )
                  })
                  : us.map(u => unitRow(u, have.has(u.id), false)))}
            </div>
          )
        })}
      </div>
      {canEdit && (
        <div className="border-t border-rule p-2 flex flex-col gap-2">
          {pls.length > 0 && (
            <button onClick={addToPlan} disabled={!count || busy} className="h-8 px-2.5 rounded bg-ink text-paper text-[length:calc(12.5px*var(--ts))] disabled:opacity-40 inline-flex items-center justify-center gap-1.5">
              {busy && <Loader2 size={13} className="animate-spin" />}
              {ko ? `계획에 ${count}개 단원 추가` : `Add ${count} ${count === 1 ? 'unit' : 'units'} to the plan`}
            </button>
          )}
          {!adding
            ? <button onClick={() => { setTarget({ cls, grade, year }); setAdding(true) }} className="h-8 px-2 rounded border border-rule-2 text-[length:calc(12.5px*var(--ts))] text-ink-2 hover:text-ink inline-flex items-center justify-center gap-1"><Plus size={13} />{ko ? '책 추가' : 'Add a book'}</button>
            : (
              <div className="flex flex-col gap-1.5">
                {target && <p className="m-0 text-[length:calc(11.5px*var(--ts))] font-semibold text-ink-2">{ko ? `${target.cls} ${target.grade}학년 · ${target.year}에 추가` : `Adds to ${target.cls} G${target.grade} · ${target.year}`}</p>}
                <input value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} placeholder={ko ? '제목' : 'Title'} aria-label={ko ? '제목' : 'Title'} className={field} />
                <select value={draft.kind} onChange={e => setDraft({ ...draft, kind: e.target.value as OwnBookDraft['kind'] })} aria-label={ko ? '종류' : 'Kind'} className={field}>{KINDS.map(k => <option key={k} value={k}>{k}</option>)}</select>
                <select value={draft.term} onChange={e => setDraft({ ...draft, term: e.target.value as Term })} aria-label={ko ? '학기' : 'Term'} className={field}>
                  {(['spring', 'fall', 'year'] as Term[]).map(t => <option key={t} value={t}>{ko ? TERM_LABEL[t].ko : TERM_LABEL[t].en}</option>)}
                </select>
                <textarea value={draft.parts} onChange={e => setDraft({ ...draft, parts: e.target.value })} rows={5} aria-label={ko ? '단원' : 'Parts'} placeholder="Week 1 · Ch 1 Pack, 2 Watch" className="px-2 py-1 bg-surface border border-rule-2 rounded text-[length:calc(12.5px*var(--ts))] text-ink w-full" />
                <p className="m-0 text-[length:calc(11px*var(--ts))] text-ink-3">{ko ? '한 줄에 한 단원.' : 'One part per line.'}</p>
                <div className="flex gap-1.5">
                  <button onClick={saveBook} disabled={busy} className="h-8 px-2.5 rounded bg-ink text-paper text-[length:calc(12.5px*var(--ts))] disabled:opacity-40 inline-flex items-center gap-1.5">{busy && <Loader2 size={13} className="animate-spin" />}{ko ? '저장' : 'Save'}</button>
                  <button onClick={() => { setAdding(false); setTarget(null) }} disabled={busy} className="h-8 px-2.5 rounded border border-rule-2 text-[length:calc(12.5px*var(--ts))] text-ink-2 hover:text-ink">{ko ? '취소' : 'Cancel'}</button>
                </div>
              </div>
            )}
        </div>
      )}
    </aside>
  )
}
