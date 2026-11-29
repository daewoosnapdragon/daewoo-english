'use client'

import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import Overlay from '@/components/ui/Overlay'
import { STRAND_LABEL, bookName, levelShort, type CurriculumBook } from '@/lib/curriculumCore'
import { TERMS, TERM_LABEL, groupByModule, planModuleKeys, planModules, type CurriculumPlacement, type Term } from '@/lib/curriculumPacing'
import { assignBook } from '@/lib/curriculumPlacementsData'
import { lastYearFor } from '@/lib/yearPlan'
import { compareLevels, ladderMarks, startingModules, neighbours, resolveLadders, type Mark, type ResolvedTrack, type Rung } from '@/lib/bookLadder'
import { useApp } from '@/lib/context'
import { conflictText, findConflicts } from '@/lib/classConflicts'
import type { Planner } from './usePlanner'
import { Check, Loader2, X } from 'lucide-react'

// ─── The book ladder: + Place on Books by class ─────────────────
// Each subject's books from easiest to hardest, with this class's books from
// last year, the next step and the one after it (2 steps up), where the classes
// either side are this year, and the three classes side by side. Pick any
// number of rungs (or Other books), give each a term, and Place them all at
// once; only picked rungs are filled dark (with a tick), and the pop-up closes after saving.

const sel = 'h-8 px-2 bg-surface border border-rule-2 rounded text-[length:calc(12.5px*var(--ts))] text-ink'
const btn = 'h-8 px-3 rounded border border-rule-2 text-[length:calc(12.5px*var(--ts))] text-ink-2 hover:text-ink disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap'
const btnP = 'h-8 px-3.5 rounded bg-accent text-white text-[length:calc(12.5px*var(--ts))] font-semibold hover:bg-accent-hover disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap'
const small = 'text-[length:calc(11.5px*var(--ts))]'
const tiny = 'block text-[length:calc(11px*var(--ts))] leading-tight mt-0.5 whitespace-nowrap'
const byTerm = (a: CurriculumPlacement, b: CurriculumPlacement) => TERMS.indexOf(a.term) - TERMS.indexOf(b.term)

const RUNG_STYLE: Record<Mark | 'none', string> = {
  none: 'bg-surface border border-rule-2 text-ink',
  lower: 'bg-paper-2 border border-rule text-ink-3',
  last: 'bg-surface border-2 border-ink-3 text-ink',
  next: 'bg-surface border-2 border-accent text-ink',
  jump: 'bg-accent-light border-2 border-dashed border-accent text-ink',
}

export default function BookLadderModal({ p, ko, me, cls, grade, year, prevYear, terms, fail, onClose }: { p: Planner; ko: boolean; me: string; cls: string; grade: number; year: string; prevYear: string; terms: Term[]; fail: (e: string | null) => boolean; onClose: () => void }) {
  const { showToast, confirmDialog } = useApp()
  const defaultTerm: Term = terms.includes('year') ? 'year' : terms[0]
  const [picks, setPicks] = useState<{ id: string; term: Term; modules: string[] }[]>([])
  const [showOthers, setShowOthers] = useState(false)
  const [saving, setSaving] = useState(false)
  const dialogRef = useRef<HTMLDivElement>(null)

  // Focus the dialog on open so Enter/Space does not re-press the + Place button behind it.
  useEffect(() => { dialogRef.current?.focus() }, [])
  // Esc, the backdrop, the X and Cancel all come here: with picks made, ask before throwing them away. Nothing closes while Place is saving.
  const picksRef = useRef(picks)
  picksRef.current = picks
  const asking = useRef(false)
  const requestClose = async () => {
    if (saving) return
    const n = picksRef.current.length
    if (!n) { onClose(); return }
    if (asking.current) return
    asking.current = true
    const ok = await confirmDialog({
      title: ko ? `고른 책 ${n}권을 버릴까요?` : `Discard ${n} picked ${n === 1 ? 'book' : 'books'}?`,
      message: ko ? '아직 배치하지 않았습니다.' : 'They have not been placed yet.',
      confirmLabel: ko ? '버리기' : 'Discard',
      cancelLabel: ko ? '계속 고르기' : 'Keep picking',
      danger: true,
    })
    asking.current = false
    if (ok) onClose()
  }
  const closeRef = useRef(requestClose)
  closeRef.current = requestClose
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Everything below is derived from the planner on each render, so a reload after Place shows at once.
  const { ladders, others } = useMemo(() => resolveLadders(p.books, p.series), [p.books, p.series])
  const seriesOf = (b: CurriculumBook) => p.series.find(s => s.id === b.series_id)
  const nameOf = (b: CurriculumBook) => bookName(b, seriesOf(b))
  // A placement's name; an anthology (Into Reading) adds the modules on its plan ("Into Reading 2 · M1–M5").
  const plName = (pl: CurriculumPlacement) => {
    const b = p.books.find(x => x.id === pl.book_id)
    if (!b) return '?'
    const mods = seriesOf(b)?.kind === 'anthology' ? planModules(p.pacing.filter(r => r.placement_id === pl.id), p.units) : ''
    return mods ? `${nameOf(b)} · ${mods}` : nameOf(b)
  }
  const termWord = (t: Term) => ko ? TERM_LABEL[t].ko : TERM_LABEL[t].en.toLowerCase()
  const gradeTag = (c: string) => ko ? `${c} ${grade}학년` : `${c} G${grade}`
  const thisYear = (c: string) => p.placements.filter(x => x.is_master && x.english_class === c && x.grade === grade && x.academic_year === year).sort(byTerm)
  const lastOf = (c: string) => lastYearFor(p.placements, c, grade, prevYear, () => true)

  const last = lastOf(cls)
  const mine = thisYear(cls)
  const nb = neighbours(cls)
  const sides = [nb.below, nb.above].filter((c): c is string => !!c)
  const sideBooks = sides.map(c => ({ c, pls: thisYear(c) }))
  const fromGrade = grade > 1 ? grade - 1 : 1
  const firstGrade = grade === 1 // a new class each year, not a class moving up
  const shown = ladders.filter(l => l.tracks.some(t => t.groups.some(g => g.rungs.some(r => r.book))))
  const otherChoices = [...others].sort((a, b) => (seriesOf(a)?.name || '').localeCompare(seriesOf(b)?.name || '') || compareLevels(seriesOf(a)?.name || '', a.level_number, b.level_number) || a.title.localeCompare(b.title))

  // An anthology's (Into Reading's) modules, in book order, to choose which go on the plan when it is assigned.
  const modulesOf = (b: CurriculumBook) => seriesOf(b)?.kind === 'anthology' ? groupByModule(p.units.filter(u => u.book_id === b.id)).filter(g => g.key !== 'other') : []
  // The picked books, each with its own term (and, for an anthology, its modules); a pick whose book has gone (retired, removed) drops out.
  const chosen = picks.flatMap(x => {
    const book = p.books.find(b => b.id === x.id && b.status !== 'retired')
    const term = terms.includes(x.term) ? x.term : defaultTerm
    if (!book) return []
    const groups = modulesOf(book)
    return [{ book, term, groups, modules: x.modules, dup: mine.some(e => e.book_id === book.id && (e.term === term || e.term === 'year' || term === 'year')) }]
  })
  // Clashes for each pick: this year's placements plus a stand-in for every pick, flagged the way a saved one would be.
  const pickFlags = findConflicts({
    placements: [...p.placements, ...chosen.map(c => ({ id: 'pick:' + c.book.id, book_id: c.book.id, english_class: cls, grade, academic_year: year, term: c.term, is_master: true, aim_date: null, created_by: null, created_at: '', updated_at: '' }))],
    year, prevYear, books: p.books, series: p.series,
    modulesOf: pl => {
      if (pl.id.startsWith('pick:')) return chosen.find(c => 'pick:' + c.book.id === pl.id)?.modules ?? []
      const b = p.books.find(x => x.id === pl.book_id)
      return b && seriesOf(b)?.kind === 'anthology' ? planModuleKeys(p.pacing.filter(r => r.placement_id === pl.id), p.units) : []
    },
  })
  const bookNameOf = (id: string) => { const b = p.books.find(x => x.id === id); return b ? nameOf(b) : '?' }
  const isPicked = (id: string) => picks.some(x => x.id === id)
  // A newly picked Into Reading book starts with last year's modules for this class, else all of them.
  const toggle = (id: string) => setPicks(ps => {
    if (ps.some(x => x.id === id)) return ps.filter(x => x.id !== id)
    const b = p.books.find(x => x.id === id)
    const all = b ? modulesOf(b).map(g => g.key) : []
    const prev = b && all.length ? last.placements.filter(x => x.book_id === b.id).flatMap(x => planModuleKeys(p.pacing.filter(r => r.placement_id === x.id), p.units)) : []
    return [...ps, { id, term: defaultTerm, modules: startingModules(prev, all) }]
  })
  const setTermOf = (id: string, term: Term) => setPicks(ps => ps.map(x => x.id === id ? { ...x, term } : x))
  const toggleModule = (id: string, key: string) => setPicks(ps => ps.map(x => x.id !== id ? x : { ...x, modules: x.modules.includes(key) ? x.modules.filter(k => k !== key) : [...x.modules, key] }))
  const setModules = (id: string, keys: string[]) => setPicks(ps => ps.map(x => x.id === id ? { ...x, modules: keys } : x))
  // The modules this class had of a book last year, as a hint beside the module buttons ("last year: M1–M8").
  const lastModules = (b: CurriculumBook) => last.placements.filter(x => x.book_id === b.id).map(x => planModules(p.pacing.filter(r => r.placement_id === x.id), p.units)).filter(Boolean).join(', ')
  const anyDup = chosen.some(c => c.dup)
  // Places every pick in turn; when all have saved the pop-up closes with a toast, otherwise the failed ones stay with the error shown.
  const assign = async () => {
    if (!chosen.length || anyDup) return
    setSaving(true)
    const done: string[] = []
    const total = chosen.length
    try {
      for (const c of chosen) {
        const units = c.groups.filter(g => c.modules.includes(g.key)).flatMap(g => g.units)
        const r = await assignBook({ book_id: c.book.id, english_class: cls, grade, academic_year: year, term: c.term }, me, nameOf(c.book), units)
        if (fail(r.error)) break
        done.push(c.book.id)
      }
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e))
    } finally {
      if (done.length) { setPicks(ps => ps.filter(x => !done.includes(x.id))); await p.reload() }
      setSaving(false)
      if (done.length === total) {
        showToast(ko ? `${gradeTag(cls)}에 ${total}권을 배치했습니다` : `Placed ${total} ${total === 1 ? 'book' : 'books'} for ${gradeTag(cls)}`)
        onClose()
      }
    }
  }

  const markTag: Record<Mark, string> = { last: firstGrade ? (ko ? '작년 1학년' : "last yr's G1") : (ko ? '작년' : 'last yr'), next: ko ? '다음 단계' : 'next step', jump: ko ? '2단계 위' : '2 steps up', lower: '' }
  const rung = (r: Rung, marks: Map<string, Mark>) => {
    const mark = marks.get(r.key)
    const b = r.book
    const missing = !b
    const retired = !!b && b.status === 'retired'
    const on = !!b && isPicked(b.id)
    const style = missing ? 'bg-paper-2 border border-dashed border-rule-2 text-ink-3' : on ? 'bg-ink border border-ink text-paper' : RUNG_STYLE[mark || 'none']
    const text = b && !r.level ? b.title : /^[^\d\s]+$/.test(r.level) ? r.level : levelShort(r.level)
    const full = b ? nameOf(b) : `${r.series} ${r.level}`
    const why = missing ? (ko ? ' · 앱에 아직 없음' : ' · not in the app yet') : retired ? (ko ? ' · 사용 안 함' : ' · retired') : ''
    const tags: { t: string; c: string }[] = []
    if (mark && mark !== 'lower') tags.push({ t: markTag[mark], c: on ? 'text-paper' : mark === 'next' ? 'text-accent font-semibold' : 'text-ink-2 font-semibold' })
    if (missing) tags.push({ t: ko ? '앱에 아직 없음' : 'not in the app yet', c: 'text-ink-3' })
    if (retired) tags.push({ t: ko ? '사용 안 함' : 'retired', c: 'text-ink-3' })
    if (b) {
      mine.filter(x => x.book_id === b.id).forEach(x => { const m = seriesOf(b)?.kind === 'anthology' ? planModules(p.pacing.filter(r => r.placement_id === x.id), p.units) : ''; tags.push({ t: `✓ ${termWord(x.term)}${m ? ` · ${m}` : ''}`, c: on ? 'text-paper' : 'text-ink font-semibold' }) })
      sideBooks.forEach(({ c, pls }) => { if (pls.some(x => x.book_id === b.id)) tags.push({ t: gradeTag(c), c: on ? 'text-paper' : 'text-info' }) })
    }
    return (
      <button key={r.key} type="button" disabled={!r.pickable} onClick={() => b && toggle(b.id)} title={full + why} aria-pressed={on}
        className={`relative min-w-[44px] max-w-[140px] px-1.5 pt-1.5 pb-1 rounded text-center text-[length:calc(12px*var(--ts))] leading-tight ${style} ${retired ? 'opacity-50' : ''} ${r.pickable ? 'cursor-pointer hover:brightness-95' : 'cursor-default'} ${on ? 'ring-2 ring-ink ring-offset-2 shadow-md' : ''}`}>
        <span className="block truncate">{on && <Check size={11} strokeWidth={3} className="inline -mt-0.5 mr-0.5" />}{text || '·'}</span>
        {tags.map((x, i) => <span key={i} className={`${tiny} ${x.c}`}>{x.t}</span>)}
      </button>
    )
  }
  const rungs = (rs: Rung[], marks: Map<string, Mark>) => <div className="flex gap-[3px] items-start">{rs.map(r => rung(r, marks))}</div>
  const reviewNote = (t: ResolvedTrack, tracks: ResolvedTrack[]) => {
    const to = tracks.find(x => x.id === t.then)
    const end = t.groups[t.groups.length - 1]?.rungs.slice(-1)[0]
    if (!to || !end) return null
    const a = `${end.series} ${end.level}`, b = to.groups[0]?.series || ''
    return <p className={`${small} text-ink-3 my-1 sm:ml-[150px]`}>↘ {ko ? `${a} 다음에는 ${b}로 복습할 수 있습니다` : `after ${a}, a class can review in ${b}`}</p>
  }

  const box = (c: string, own: boolean, pls: CurriculumPlacement[]) => {
    const lastYr = own || pls.length === 0 ? lastOf(c) : null
    return (
      <div key={c} className={`flex-1 min-w-0 rounded border px-3 py-2.5 ${own ? 'border-accent bg-accent-light/40' : 'border-rule bg-surface'}`}>
        <p className="text-[length:calc(12.5px*var(--ts))] font-semibold text-ink">{gradeTag(c)} {own && <span className={`${small} font-normal text-ink-3`}>{ko ? '(지금까지)' : '(so far)'}</span>}</p>
        {pls.length === 0 && <p className={`${small} text-ink-3`}>{ko ? '아직 없음' : 'Nothing yet'}</p>}
        {pls.map(x => <p key={x.id} className="text-[length:calc(12.5px*var(--ts))] text-ink-2 my-0.5">{plName(x)} · {termWord(x.term)}</p>)}
        {lastYr && lastYr.placements.length > 0 && <p className={`${small} text-ink-3 mt-1`}>{ko ? `작년 ${lastYr.grade}학년` : `Last year as G${lastYr.grade}`}: {lastYr.placements.map(plName).join(', ')}</p>}
      </div>
    )
  }

  const sw = (cls_: string) => <i className={`inline-block w-3 h-3 rounded-sm align-[-2px] mr-1 ${cls_}`} />
  return (
    <Overlay>
      <div className="fixed inset-0 bg-black/40 z-[100] flex items-start sm:items-center justify-center p-3 sm:p-6" onMouseDown={e => { if (e.target === e.currentTarget) requestClose() }}>
        <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`${cls} · ${ko ? `${grade}학년` : `Grade ${grade}`}`} className="bg-surface rounded shadow-xl w-full max-w-[1100px] max-h-[calc(100vh-24px)] sm:max-h-[calc(100vh-48px)] flex flex-col outline-none">
          <div className="flex items-baseline gap-x-3 gap-y-1 flex-wrap px-5 py-4 border-b border-rule">
            <h3 className="font-display text-[length:calc(20px*var(--ts))] font-semibold text-ink">{cls} · {ko ? `${grade}학년` : `Grade ${grade}`}</h3>
            <span className="text-[length:calc(12.5px*var(--ts))] text-ink-3">{ko ? `${year} 계획` : `planning ${year}`} · {firstGrade ? (ko ? `작년 ${cls} 1학년` : `last year's ${cls} G1`) : (ko ? `${cls} ${fromGrade}학년에서 올라옴` : `moves up from ${cls} G${fromGrade}`)}</span>
            <button onClick={requestClose} aria-label={ko ? '닫기' : 'Close'} className="ml-auto self-center p-1.5 rounded text-ink-3 hover:text-ink hover:bg-paper-2"><X size={16} /></button>
          </div>

          <div className="overflow-y-auto min-h-[200px]">
            <div className={`${small} text-ink-3 flex gap-x-4 gap-y-1 flex-wrap px-5 py-2 sticky top-0 z-10 bg-surface border-b border-rule`}>
              <span>{sw('border-2 border-ink-3')}{firstGrade ? (ko ? '작년 1학년' : "last year's G1") : (ko ? '작년' : 'last year')}</span>
              {!firstGrade && <span>{sw('border-2 border-accent')}{ko ? '다음 단계' : 'next step'}</span>}
              <span>{sw('bg-ink')}{ko ? '선택함' : 'picked'}</span>
              {sides.length > 0 && <span className="text-info">{sides.map(gradeTag).join(' / ')} {ko ? '= 올해 양옆 반의 위치' : '= where the classes either side are this year'}</span>}
            </div>

            {shown.length === 0 && (
              <p className={`${small} text-ink-3 px-5 py-4 border-b border-rule`}>{ko ? '앱에 사다리 책이 아직 없습니다. 아래 "다른 책…"을 사용하세요.' : 'No ladder books in the app yet; use Other books… below.'}</p>
            )}

            {shown.map(l => {
              const marks = ladderMarks(l, last.placements, { onlyLast: firstGrade })
              const multi = l.tracks.length > 1
              return (
                <section key={l.strand} className="px-5 py-3.5 border-b border-rule">
                  <h4 className={`${small} uppercase tracking-wider text-ink-3 mb-2`}>{ko ? STRAND_LABEL[l.strand].ko : STRAND_LABEL[l.strand].en}</h4>
                  {multi ? l.tracks.map(t => (
                    <Fragment key={t.id}>
                      <div className="flex flex-col sm:flex-row sm:items-start gap-1 sm:gap-2 my-1">
                        <span className="text-[length:calc(12px*var(--ts))] text-ink-3 sm:w-[142px] sm:pt-1.5 shrink-0">{t.groups.map(g => g.series).join(' → ')}</span>
                        <div className="overflow-x-auto">{rungs(t.groups.flatMap(g => g.rungs), marks)}</div>
                      </div>
                      {t.then && reviewNote(t, l.tracks)}
                    </Fragment>
                  )) : l.tracks.map(t => (
                    <div key={t.id} className="flex flex-wrap gap-y-2 items-start">
                      {t.groups.filter(g => g.rungs.length > 0).map(g => (
                        <div key={g.series} className="flex flex-col mr-2.5 max-w-full">
                          <span className="text-[length:calc(11px*var(--ts))] text-ink-3 mb-0.5 ml-0.5">{g.series}</span>
                          <div className="overflow-x-auto">{rungs(g.rungs, marks)}</div>
                        </div>
                      ))}
                    </div>
                  ))}
                </section>
              )
            })}

            <section className="px-5 py-3.5">
              <h4 className={`${small} uppercase tracking-wider text-ink-3 mb-2`}>{ko ? '올해 나란히 보기' : 'Side by side this year'}</h4>
              <div className="flex flex-col sm:flex-row gap-3">
                {nb.below && box(nb.below, false, sideBooks.find(s => s.c === nb.below)!.pls)}
                {box(cls, true, mine)}
                {nb.above && box(nb.above, false, sideBooks.find(s => s.c === nb.above)!.pls)}
              </div>
            </section>
          </div>

          <div className="border-t border-rule px-5 py-3 flex flex-col gap-2">
            {showOthers && (
              <label className={`${small} text-ink-3 flex items-center gap-2 flex-wrap`}>{ko ? '다른 책' : 'Other books'}
                <select value="" onChange={e => { const id = e.target.value; if (id && !isPicked(id)) toggle(id) }} className={`${sel} min-w-[240px] max-w-full`}>
                  <option value="">{ko ? '책 고르기…' : 'Pick a book…'}</option>
                  {otherChoices.map(b => <option key={b.id} value={b.id} disabled={isPicked(b.id)}>{nameOf(b)}{seriesOf(b)?.kind === 'anthology' ? (ko ? ' (선집)' : ' (anthology)') : ''}</option>)}
                </select>
              </label>
            )}
            {chosen.length > 0 && (
              <div className="flex gap-2 flex-wrap">
                {chosen.map(c => {
                  const lastMods = c.groups.length ? lastModules(c.book) : ''
                  const why = (pickFlags.get('pick:' + c.book.id) || []).map(f => conflictText(f, grade, bookNameOf, ko))
                  return (
                  <div key={c.book.id} className="flex flex-col gap-0.5">
                  <span className={`inline-flex items-center gap-1.5 flex-wrap min-h-8 py-1 pl-2.5 pr-1 rounded border ${c.dup ? 'border-warn' : 'border-ink'} bg-paper-2 text-[length:calc(12.5px*var(--ts))] text-ink`}>
                    <b className="font-semibold">{nameOf(c.book)}</b>
                    <select value={c.term} onChange={e => setTermOf(c.book.id, e.target.value as Term)} aria-label={ko ? '기간' : 'Term'} className="h-6 px-1 bg-surface border border-rule-2 rounded text-[length:calc(12px*var(--ts))] text-ink">{terms.map(t => <option key={t} value={t}>{ko ? TERM_LABEL[t].ko : TERM_LABEL[t].en}</option>)}</select>
                    {c.groups.length > 0 && (
                      <span className="inline-flex items-center gap-1 flex-wrap" role="group" aria-label={ko ? '모듈' : 'Modules'}>
                        <span className={`${small} text-ink-3`}>{ko ? '모듈' : 'Modules'}</span>
                        {c.groups.map(g => {
                          const on = c.modules.includes(g.key)
                          return <button key={g.key} type="button" aria-pressed={on} title={g.label} onClick={() => toggleModule(c.book.id, g.key)}
                            className={`h-6 min-w-[30px] px-1 rounded border text-[length:calc(11.5px*var(--ts))] ${on ? 'bg-ink border-ink text-paper font-semibold' : 'bg-surface border-rule-2 text-ink-2 hover:text-ink'}`}>{g.key}</button>
                        })}
                        <button type="button" onClick={() => setModules(c.book.id, c.modules.length === c.groups.length ? [] : c.groups.map(g => g.key))} className={`${small} text-ink-3 hover:text-ink underline px-0.5`}>{c.modules.length === c.groups.length ? (ko ? '모두 빼기' : 'none') : (ko ? '모두' : 'all')}</button>
                        {lastMods && <span className={`${small} text-ink-3`}>{ko ? `작년: ${lastMods}` : `last year: ${lastMods}`}</span>}
                      </span>
                    )}
                    {c.dup && <span className="text-[length:calc(11.5px*var(--ts))] text-warn">{ko ? '이미 배치됨' : 'already placed for this term'}</span>}
                    <button onClick={() => toggle(c.book.id)} aria-label={ko ? `${nameOf(c.book)} 빼기` : `Take ${nameOf(c.book)} off the picks`} title={ko ? '빼기' : 'Take off the picks'} className="p-1 rounded text-ink-3 hover:text-ink hover:bg-surface"><X size={12} aria-hidden /></button>
                  </span>
                  {why.map((w, i) => <span key={i} className={`${small} text-warn`}>{w}</span>)}
                  </div>
                  )
                })}
              </div>
            )}
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-[length:calc(12.5px*var(--ts))] text-ink-3 min-w-0">{chosen.length ? (ko ? `${chosen.length}권 선택함` : `${chosen.length} ${chosen.length === 1 ? 'book' : 'books'} picked`) : (ko ? '사다리에서 책을 하나 이상 고르세요' : 'Pick one or more books on the ladders')}</span>
              {chosen.length > 1 && <button onClick={() => setPicks([])} className={`${small} text-ink-3 hover:text-ink underline`}>{ko ? '모두 빼기' : 'Take them all off'}</button>}
              <span className="flex-1" />
              <button onClick={requestClose} className={btn}>{ko ? '취소' : 'Cancel'}</button>
              <button onClick={() => setShowOthers(v => !v)} className={`${btn} ${showOthers ? 'bg-paper-2 text-ink' : ''}`}>{ko ? '다른 책…' : 'Other books…'}</button>
              <button onClick={assign} disabled={!chosen.length || saving || anyDup} className={btnP}>{saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}{ko ? (chosen.length > 0 ? `${chosen.length}권 배치` : '배치') : chosen.length > 0 ? `Place ${chosen.length} ${chosen.length === 1 ? 'book' : 'books'}` : 'Place'}</button>
            </div>
          </div>
        </div>
      </div>
    </Overlay>
  )
}
