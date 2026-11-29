'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { GRADES } from '@/types'
import { bookTone, colorHex, shownBookName, splitUnitTitle, type CurriculumUnit } from '@/lib/curriculumCore'
import { TERM_LABEL, groupByModule, masterRows, sectionKey, type Term } from '@/lib/curriculumPacing'
import { moduleGroups } from '@/lib/yearPlan'
import { hasSections } from '@/lib/classPlan'
import { MY_UNITS, addOwnBook, addOwnUnit, deleteOwnUnit, dropPacingMany, offerPacingUndo, placeUnits, type OwnBookDraft } from '@/lib/curriculumPlacementsData'
import { useApp } from '@/lib/context'
import type { Planner } from './usePlanner'
import OwnUnitForm, { type OwnUnitDraft } from './OwnUnitForm'
import { ChevronDown, ChevronRight, Loader2, Plus, Trash2 } from 'lucide-react'
import { placementRank } from '@/lib/bookLadder'

// ─── Class plans: the sidebar ────────────────────────────────────
// The books assigned to this class for the picked grade, each folding to its
// units in book order. Tick units and "Add to the plan" puts them on the
// class's plan (at their place in the book); units already there are crossed
// out. An anthology (Into Reading) lists its stories by module, and a book in
// sections (Science of Reading) its units by section, with a tick per module or
// section; modules start folded except the one the class is in (else the first
// with units not on the plan). The Add / Take off button shows only once
// something is ticked or unticked, and says both ("Add 3 · Take off 2"); the toast after
// a Save has Undo. "+ My own unit" adds one made-up unit to the class's My units
// book (the same small form as Lesson Plans' month panel); "+ Add a book with
// parts" makes a book of the teacher's own (a novel, a workbook) with its parts
// for this class. A unit of the class's My units book has a delete button (it asks first).

export const SIDEBAR_GRADE_KEY = 'classplan-sidebar-grade'
const TERM_TAG: Record<Term, { en: string; ko: string }> = { spring: { en: 'Spring', ko: '봄' }, fall: { en: 'Fall', ko: '가을' }, year: { en: 'Year', ko: '한 해' } }
const KINDS: OwnBookDraft['kind'][] = ['Novel study', 'Reading', 'Grammar', 'Phonics', 'Speaking', 'Writing', 'Other']
const field = 'h-8 px-2 bg-surface border border-rule-2 rounded text-[length:calc(12.5px*var(--ts))] text-ink w-full'
// Primary: the accent, as on Books by class, the ladder and Lesson Plans. Secondary: bordered.
const btnP = 'h-8 px-2.5 rounded bg-accent text-white font-semibold hover:bg-accent-hover text-[length:calc(12.5px*var(--ts))] disabled:opacity-50 inline-flex items-center justify-center gap-1.5'
const btnS = 'h-8 px-2.5 rounded border border-rule-2 text-[length:calc(12.5px*var(--ts))] text-ink-2 hover:text-ink inline-flex items-center gap-1'
// addOwnUnit's and addOwnBook's own English messages, in Korean; anything else (a database message) is shown as it came.
const KO_ERR: Record<string, string> = {
  'Give the unit a name': '단원 이름을 적어 주세요',
  'Could not add the unit': '단원을 추가하지 못했습니다',
  'Could not add the book': '교재를 추가하지 못했습니다',
  'Could not find the new unit': '새 단원을 찾지 못했습니다',
  'Could not add the series': '시리즈를 추가하지 못했습니다',
  'Give the book a title': '교재 제목을 적어 주세요',
  'Add at least one part, one per line': '한 줄에 하나씩, 부분을 하나 이상 적어 주세요',
}
const inKo = (e: string | null, ko: boolean) => (e && ko && KO_ERR[e]) || e

/** `anchors`: where the class is in each book (by placement id), so the module it is in starts open. */
interface Props { p: Planner; cls: string; year: string; grade: number; onGrade: (g: number) => void; canEdit: boolean; ko: boolean; me: string; fail: (e: string | null) => boolean; anchors?: Map<string, { unitId: string }> }

export default function PlanSidebar({ p, cls, year, grade, onGrade, canEdit, ko, me, fail, anchors }: Props) {
  const { currentTeacher, confirmDialog, showToast, semesters } = useApp()
  const isAdmin = currentTeacher?.role === 'admin'
  const [ticked, setTicked] = useState<Set<string>>(new Set())    // units not on the plan, ticked to add
  const [untick, setUntick] = useState<Set<string>>(new Set())    // units on the plan, unticked to take off
  const [closed, setClosed] = useState<Set<string>>(new Set())   // placements folded; open by default
  const [modOpen, setModOpen] = useState<Record<string, boolean>>({})   // modules folded or opened by hand, by `${placement}|${module}`; otherwise the default below
  // The module each book opens on, worked out once per class, grade, year and anchor, so adding units does not move it.
  const defaultOpen = useRef(new Map<string, string>())
  const [busy, setBusy] = useState(false)
  const [adding, setAdding] = useState<'unit' | 'book' | null>(null)   // which of the two forms is open
  const [target, setTarget] = useState<{ cls: string; grade: number; year: string } | null>(null)   // where the open form saves, fixed when it opened
  const [draft, setDraft] = useState<OwnBookDraft>({ title: '', kind: 'Novel study', term: 'spring', parts: '' })

  useEffect(() => { setTicked(new Set()); setUntick(new Set()) }, [cls, year, grade])
  useEffect(() => {
    if (target && (target.cls !== cls || target.year !== year)) { setAdding(null); setTarget(null); setDraft(d => ({ title: '', kind: d.kind, term: d.term, parts: '' })) }
  }, [cls, year, target])

  const pls = useMemo(() => p.placements.filter(x => x.english_class === cls && x.grade === grade && x.academic_year === year && x.is_master)
    .sort((a, b) => placementRank(a, p.books, p.series) - placementRank(b, p.books, p.series) || a.created_at.localeCompare(b.created_at)), [p.placements, p.books, p.series, cls, grade, year])
  const placedBy = (plId: string) => new Set(masterRows(p.pacing, plId).map(r => r.unit_id))
  const unitsOf = (bookId: string) => p.units.filter(u => u.book_id === bookId).sort((a, b) => a.sort_order - b.sort_order)

  // A tick means "on the plan after saving": ticking a unit that is not on it adds it; unticking one that is takes it off.
  const flip = (set: React.Dispatch<React.SetStateAction<Set<string>>>, id: string) => set(t => { const n = new Set(t); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const toggle = (id: string, placed: boolean) => flip(placed ? setUntick : setTicked, id)
  const isOn = (id: string, placed: boolean) => placed ? !untick.has(id) : ticked.has(id)
  const setMany = (units: { id: string; placed: boolean }[], on: boolean) => {
    setTicked(t => { const n = new Set(t); units.filter(u => !u.placed).forEach(u => on ? n.add(u.id) : n.delete(u.id)); return n })
    setUntick(t => { const n = new Set(t); units.filter(u => u.placed).forEach(u => on ? n.delete(u.id) : n.add(u.id)); return n })
  }
  const fold = (id: string) => setClosed(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const foldMod = (key: string, nowOpen: boolean) => setModOpen(m => ({ ...m, [key]: !nowOpen }))

  const count = pls.reduce((n, pl) => { const have = placedBy(pl.id); return n + unitsOf(pl.book_id).filter(u => ticked.has(u.id) && !have.has(u.id)).length }, 0)
  const offCount = pls.reduce((n, pl) => n + masterRows(p.pacing, pl.id).filter(r => untick.has(r.unit_id)).length, 0)

  // Takes the unticked units off first, then adds the ticked ones in book order; the toast after it has Undo.
  // Undo puts back only the rows this Save wrote: the rows it took off, the rows it renumbered and the rows it added.
  // A Save that stops part-way still offers Undo for what it did.
  const save = async () => {
    if (busy || (!count && !offCount)) return
    setBusy(true)
    const nAdd = count, nOff = offCount
    const offOf = (plId: string) => masterRows(p.pacing, plId).filter(r => untick.has(r.unit_id)).map(r => r.id)
    const addOf = (pl: typeof pls[number]) => { const have = placedBy(pl.id); return unitsOf(pl.book_id).filter(u => ticked.has(u.id) && !have.has(u.id)) }
    // As they were: the rows of the books this Save changes, nothing else.
    const changing = pls.filter(pl => offOf(pl.id).length || addOf(pl).length)
    const ids = new Set(changing.map(pl => pl.id))
    const snap = { rows: p.pacing.filter(r => ids.has(r.placement_id)).map(r => ({ ...r })), placementIds: changing.map(pl => pl.id),
      deleted: [] as string[], patched: [] as string[], inserted: [] as string[] }
    const label = `the sidebar's Save · ${cls} G${grade}`
    const nameOf = (pl: typeof pls[number]) => { const b = p.books.find(x => x.id === pl.book_id); return `${b ? shownBookName(b, p.series.find(s => s.id === b.series_id)) : '?'} · ${cls} G${grade}` }
    // Stopped part-way: the error, with Undo for whatever was written before it (when anything was).
    const stopped = async (err: string) => {
      await p.reload()
      if (!snap.deleted.length && !snap.patched.length && !snap.inserted.length) { fail(err); return }
      offerPacingUndo({ message: ko ? `일부만 저장했습니다: ${err}` : `Only part of it was saved: ${err}`, snap, label, ko, showToast, reload: p.reload, busy: setBusy, tone: 'error' })
    }
    try {
      for (const pl of changing) {
        const off = offOf(pl.id)
        if (!off.length) continue
        const err = await dropPacingMany(off, nameOf(pl))
        if (err) { await stopped(err); return }
        snap.deleted.push(...off)
      }
      const fresh = offCount ? p.pacing.filter(r => !untick.has(r.unit_id) || !ids.has(r.placement_id)) : p.pacing
      for (const pl of changing) {
        const toPlace = addOf(pl)
        if (!toPlace.length) continue
        const r = await placeUnits(pl.id, toPlace, masterRows(fresh, pl.id), unitsOf(pl.book_id), nameOf(pl))
        snap.inserted.push(...r.inserted); snap.patched.push(...r.moved)
        if (r.error) { await stopped(r.error); return }
      }
      await p.reload()
      setTicked(new Set()); setUntick(new Set())
      offerPacingUndo({
        message: ko ? [nAdd ? `${nAdd}개 단원을 계획에 추가했습니다` : '', nOff ? `${nOff}개를 계획에서 뺐습니다` : ''].filter(Boolean).join(' · ')
          : [nAdd ? `Added ${nAdd} ${nAdd === 1 ? 'unit' : 'units'} to the plan` : '', nOff ? `${nAdd ? 'took' : 'Took'} ${nOff} off the plan` : ''].filter(Boolean).join(' · '),
        snap, label, ko, showToast, reload: p.reload, busy: setBusy,
      })
    } finally { setBusy(false) }
  }

  const saveBook = async () => {
    if (busy || !target) return
    const tgt = target
    setBusy(true)
    try {
      const r = await addOwnBook(draft, { english_class: tgt.cls, grade: tgt.grade, academic_year: tgt.year }, me, p.series)
      if (fail(inKo(r.error, ko))) return
      await p.reload()
      setDraft({ title: '', kind: draft.kind, term: draft.term, parts: '' })
      setAdding(null); setTarget(null)
      if (r.placementId) setClosed(s => { const n = new Set(s); n.delete(r.placementId!); return n })
    } finally { setBusy(false) }
  }

  // + My own unit: one made-up unit at the end of the class's My units book (made the first time), as on Lesson Plans.
  const saveUnit = async (d: OwnUnitDraft): Promise<string | null> => {
    if (!target) return null
    if (!me) return ko ? '로그인한 뒤 단원을 추가하세요' : 'Sign in to add a unit'
    const tgt = target, t = new Date()
    const r = await addOwnUnit(d, { english_class: tgt.cls, grade: tgt.grade, academic_year: tgt.year, monthFirst: `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-01` }, me,
      { placements: p.placements, books: p.books, series: p.series, pacing: p.pacing, units: p.units, semesters }, '/curriculum')
    if (r.error) return inKo(r.error, ko)
    // Waits for the reload so a second unit finds the My units book rather than making another.
    await p.reload()
    if (r.placementId) setClosed(s => { const n = new Set(s); n.delete(r.placementId!); return n })
    showToast(ko ? `${MY_UNITS}에 ${d.name}을(를) 추가했습니다` : `Added ${d.name} to ${MY_UNITS}`, { tone: 'info' })
    return null
  }

  // One of the teacher's own units: asked, then deleted (its plan rows go; lesson plans already written keep their words).
  const removeOwn = async (u: CurriculumUnit, plId: string) => {
    if (busy) return
    const name = splitUnitTitle(u.title).name || u.title
    const ok = await confirmDialog({
      title: ko ? `"${name}"을(를) 삭제할까요?` : `Delete "${name}"?`,
      message: ko ? '학급 계획과 이 목록에서 빠집니다. 이미 쓴 수업 계획의 글은 그대로입니다.' : 'It comes off the class plan and this list. Lessons you have already written keep their words.',
      confirmLabel: ko ? '삭제' : 'Delete',
    })
    if (!ok) return
    setBusy(true)
    try {
      if (fail(await deleteOwnUnit(u.id, plId, p, `${name} · ${cls} G${grade}`))) return
      setTicked(t => { const n = new Set(t); n.delete(u.id); return n }); setUntick(t => { const n = new Set(t); n.delete(u.id); return n })
      await p.reload()
    } finally { setBusy(false) }
  }

  const unitRow = (u: CurriculumUnit, placed: boolean, indent: boolean, ownPl?: string) => {
    const t = splitUnitTitle(u.title)
    const name = t.name || u.title
    return (
      <label key={u.id} className={`group flex items-center gap-2 px-2 py-1 ${indent ? 'pl-6' : ''} ${!canEdit ? 'opacity-50' : 'cursor-pointer hover:bg-paper'}`} title={placed ? (untick.has(u.id) ? (ko ? '저장하면 계획에서 빠집니다' : 'Comes off the plan when you save') : (ko ? '계획에 있습니다 · 체크를 풀면 뺍니다' : 'On the plan · untick to take it off')) : u.title}>
        <input type="checkbox" checked={isOn(u.id, placed)} disabled={!canEdit} onChange={() => toggle(u.id, placed)} />
        {t.badge.length <= 8 && t.badge ? <span className="text-[length:calc(11px*var(--ts))] font-mono tabular-nums text-ink-3 whitespace-nowrap w-[5.2em] shrink-0">{t.badge}</span> : null}
        <span className={`text-[length:calc(12px*var(--ts))] truncate ${ownPl && canEdit ? 'min-w-0 flex-1' : ''} ${placed && untick.has(u.id) ? 'line-through text-ink-3' : placed ? 'text-ink font-medium' : 'text-ink'}`}>{t.name}</span>
        {ownPl && canEdit && (
          <button type="button" aria-label={ko ? `${name} 삭제` : `Delete ${name}`} title={ko ? `${name} 삭제` : `Delete ${name}`} disabled={busy}
            onPointerDown={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()}
            onClick={e => { e.preventDefault(); e.stopPropagation(); void removeOwn(u, ownPl) }}
            className="shrink-0 p-0.5 rounded text-ink-3 hover:text-ink hover:bg-paper-2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 disabled:cursor-wait">
            <Trash2 size={12} aria-hidden />
          </button>
        )}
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
            {isAdmin && <>{' '}{ko ? '“반별 교재”에서 배치하세요.' : 'Place them on Books by class.'}</>}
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
          const ownPl = b.title === MY_UNITS ? pl.id : undefined
          // By module (an anthology) or by section (a book whose units come in sections); else a plain list.
          const grouped = isAnth || hasSections(us.map(u => sectionKey(u.title)))
          const groups = grouped ? groupByModule(us) : []
          // "Module 7 · The Big Outdoors" where the units' summaries name the module.
          const names = new Map(moduleGroups(us.map(u => ({ title: u.title, summary: u.summary || '' }))).filter(g => g.label !== g.key).map(g => [g.key, g.label.slice(g.key.length).replace(/^\s*·\s*/, '')] as const))
          // Open unless folded by hand: the module the class is in, else the first with units not on the plan, else the first.
          const anchorUnit = anchors?.get(pl.id)?.unitId
          const dk = `${cls}|${grade}|${year}|${pl.id}|${anchorUnit || ''}`
          if (groups.length && !defaultOpen.current.has(dk)) defaultOpen.current.set(dk, (groups.find(g => !!anchorUnit && g.units.some(u => u.id === anchorUnit)) ?? groups.find(g => g.units.some(u => !have.has(u.id))) ?? groups[0]).key)
          const openByDefault = defaultOpen.current.get(dk)
          return (
            <div key={pl.id} className="border-b border-rule last:border-b-0" style={{ borderLeft: `4px solid ${colorHex(se?.color || 'slate')}` }}>
              <div className="flex items-center gap-1.5 pl-2 hover:bg-paper">
                {/* Tick all: the whole book on the plan (or off it) when you save. */}
                {canEdit && us.length > 0 && (() => {
                  const all = us.every(u => isOn(u.id, have.has(u.id))), some = us.some(u => isOn(u.id, have.has(u.id)))
                  const name = shownBookName(b, se)
                  return <input type="checkbox" checked={all} aria-label={ko ? `${name} 단원 모두 체크` : `Tick every unit of ${name}`} title={all ? (ko ? '모두 체크 풀기' : 'Untick all') : (ko ? '모두 체크' : 'Tick all')}
                    ref={el => { if (el) el.indeterminate = some && !all }} onChange={() => setMany(us.map(u => ({ id: u.id, placed: have.has(u.id) })), !all)} />
                })()}
                <button onClick={() => fold(pl.id)} aria-expanded={open} className="min-w-0 flex-1 flex items-center gap-1.5 pr-2 py-1.5 text-left">
                  {open ? <ChevronDown size={13} className="text-ink-3 shrink-0" /> : <ChevronRight size={13} className="text-ink-3 shrink-0" />}
                  <span className="min-w-0 flex-1 truncate text-[length:calc(12.5px*var(--ts))] font-medium text-ink" title={shownBookName(b, se)}>{shownBookName(b, se)}</span>
                  <span className="shrink-0 text-[length:calc(11px*var(--ts))] font-semibold px-1 rounded bg-paper-3 text-ink-2" style={{ color: tone.text }}>{ko ? TERM_TAG[pl.term].ko : TERM_TAG[pl.term].en}</span>
                </button>
              </div>
              {open && (us.length === 0
                ? <p className="m-0 px-3 pb-2 text-[length:calc(11.5px*var(--ts))] text-ink-3">{ko ? '이 책에는 아직 단원이 없습니다.' : 'No units in this book yet.'}</p>
                : grouped
                  ? groups.map(g => {
                    const all = g.units.length > 0 && g.units.every(u => isOn(u.id, have.has(u.id))), some = g.units.some(u => isOn(u.id, have.has(u.id)))
                    const mk = `${pl.id}|${g.key}`, mOpen = modOpen[mk] ?? g.key === openByDefault
                    const label = names.get(g.key) ? `${g.label} · ${names.get(g.key)}` : g.label
                    return (
                      <div key={g.key}>
                        <div className={`flex items-center gap-2 px-2 py-1 bg-paper-2 ${canEdit ? '' : 'opacity-50'}`}>
                          <input type="checkbox" checked={all} disabled={!canEdit} aria-label={label} ref={el => { if (el) el.indeterminate = some && !all }} onChange={() => setMany(g.units.map(u => ({ id: u.id, placed: have.has(u.id) })), !all)} />
                          <button onClick={() => foldMod(mk, mOpen)} aria-expanded={mOpen} title={label} className="min-w-0 flex-1 flex items-center gap-1 text-left">
                            {mOpen ? <ChevronDown size={12} className="text-ink-3 shrink-0" /> : <ChevronRight size={12} className="text-ink-3 shrink-0" />}
                            <span className="min-w-0 flex-1 text-[length:calc(11.5px*var(--ts))] font-semibold text-ink truncate">{label}</span>
                            <span className="shrink-0 text-[length:calc(11px*var(--ts))] text-ink-3 tabular-nums">{g.units.filter(u => have.has(u.id)).length}/{g.units.length}</span>
                          </button>
                        </div>
                        {mOpen && g.units.map(u => unitRow(u, have.has(u.id), true, ownPl))}
                      </div>
                    )
                  })
                  : us.map(u => unitRow(u, have.has(u.id), false, ownPl)))}
            </div>
          )
        })}
      </div>
      {canEdit && (
        <div className="border-t border-rule p-2 flex flex-col gap-2">
          {pls.length > 0 && !count && !offCount && <p className="m-0 text-[length:calc(11.5px*var(--ts))] text-ink-3">{ko ? '단원에 체크하면 계획에 추가하고, 체크를 풀면 계획에서 뺍니다. 책 이름 옆 상자는 모두 체크합니다.' : 'Tick units to add them, untick to take them off. The box by a book’s name ticks them all.'}</p>}
          {pls.length > 0 && (count > 0 || offCount > 0) && (
            <button onClick={save} disabled={(!count && !offCount) || busy} className={btnP}>
              {busy && <Loader2 size={13} className="animate-spin" />}
              {ko
                ? (offCount && count ? `${count}개 추가 · ${offCount}개 빼기` : offCount ? `계획에서 ${offCount}개 단원 빼기` : `계획에 ${count}개 단원 추가`)
                : offCount && count ? `Add ${count} · Take off ${offCount}` : offCount ? `Take ${offCount} ${offCount === 1 ? 'unit' : 'units'} off the plan` : `Add ${count} ${count === 1 ? 'unit' : 'units'} to the plan`}
            </button>
          )}
          {adding === 'unit' ? (
            <OwnUnitForm ko={ko} onAdd={saveUnit} onClose={() => { setAdding(null); setTarget(null) }}
              heading={target ? (ko ? `${target.cls} ${target.grade}학년 · ${target.year}에 추가` : `Adds to ${target.cls} G${target.grade} · ${target.year}`) : undefined} />
          ) : adding === 'book' ? (
            <div className="flex flex-col gap-1.5">
              {target && <p className="m-0 text-[length:calc(11.5px*var(--ts))] font-semibold text-ink-2">{ko ? `${target.cls} ${target.grade}학년 · ${target.year}에 추가` : `Adds to ${target.cls} G${target.grade} · ${target.year}`}</p>}
              <input value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} placeholder={ko ? '제목' : 'Title'} aria-label={ko ? '제목' : 'Title'} className={field} autoFocus />
              <select value={draft.kind} onChange={e => setDraft({ ...draft, kind: e.target.value as OwnBookDraft['kind'] })} aria-label={ko ? '종류' : 'Kind'} className={field}>{KINDS.map(k => <option key={k} value={k}>{k}</option>)}</select>
              <select value={draft.term} onChange={e => setDraft({ ...draft, term: e.target.value as Term })} aria-label={ko ? '학기' : 'Term'} className={field}>
                {(['spring', 'fall', 'year'] as Term[]).map(t => <option key={t} value={t}>{ko ? TERM_LABEL[t].ko : TERM_LABEL[t].en}</option>)}
              </select>
              <textarea value={draft.parts} onChange={e => setDraft({ ...draft, parts: e.target.value })} rows={5} aria-label={ko ? '단원' : 'Parts'} placeholder="Week 1 · Ch 1 Pack, 2 Watch" className="px-2 py-1 bg-surface border border-rule-2 rounded text-[length:calc(12.5px*var(--ts))] text-ink w-full" />
              <p className="m-0 text-[length:calc(11px*var(--ts))] text-ink-3">{ko ? '한 줄에 한 단원.' : 'One part per line.'}</p>
              <div className="flex gap-1.5">
                <button onClick={saveBook} disabled={busy} className={btnP}>{busy && <Loader2 size={13} className="animate-spin" />}{ko ? '저장' : 'Save'}</button>
                <button onClick={() => { setAdding(null); setTarget(null) }} disabled={busy} className={btnS}>{ko ? '취소' : 'Cancel'}</button>
              </div>
            </div>
          ) : (
            <>
              <button onClick={() => { setTarget({ cls, grade, year }); setAdding('unit') }} className={`${btnS} justify-center`}><Plus size={13} aria-hidden />{ko ? '나만의 단원' : 'My own unit'}</button>
              <button onClick={() => { setTarget({ cls, grade, year }); setAdding('book') }} className={`${btnS} justify-center`}><Plus size={13} aria-hidden />{ko ? '단원이 있는 책 추가' : 'Add a book with parts'}</button>
            </>
          )}
        </div>
      )}
    </aside>
  )
}
