'use client'

import Loading from '@/components/brand/Loading'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '@/lib/context'
import { GRADES, PLACED_ENGLISH_CLASSES } from '@/types'
import { classDot } from '@/lib/utils'
import { STRAND_LABEL, bookName, colorHex, levelShort, type CurriculumBook } from '@/lib/curriculumCore'
import { TERMS, TERM_LABEL, academicYears, termsFor, yearWeeks, type CurriculumPlacement, type Term } from '@/lib/curriculumPacing'
import { assignBook, copyPlacements, deletePlacement, setAimDate, updatePlacementTerm } from '@/lib/curriculumPlacementsData'
import { usePlanner, type Planner } from './usePlanner'
import PeriodsLine from './PeriodsLine'
import { Check, Copy, Loader2, Plus, Trash2 } from 'lucide-react'
import { lastYearFor, suggestBook } from '@/lib/yearPlan'
import { needsUpdate } from '@/lib/dbUpdate'

// ─── Books by class: every class's books at a glance (admin) ────────────────
// One grid for the year: a row per level, a column per grade, each book as a
// chip. Assigning a book is a book and a term; its units are paced on Class
// plans. Under the books, last year's book in grey and, where a subject has
// none yet, the next one to offer. Copy brings another grade's books over.

const sel = 'h-8 px-2 bg-surface border border-rule-2 rounded text-[length:calc(12.5px*var(--ts))] text-ink'
const btn = 'h-8 px-3 rounded border border-rule-2 text-[length:calc(12.5px*var(--ts))] text-ink-2 hover:text-ink disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap'
const btnP = 'h-8 px-3.5 rounded bg-accent text-white text-[length:calc(12.5px*var(--ts))] font-semibold hover:bg-accent-hover disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap'
const btnSBase = 'h-7 px-2 rounded border text-[length:calc(11.5px*var(--ts))] disabled:opacity-40 inline-flex items-center gap-1 whitespace-nowrap'
const btnS = `${btnSBase} border-rule-2 text-ink-2 hover:text-ink`
const num = (n: number) => Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10)
const rowKey = (cls: string, grade: number) => `${cls}|${grade}`

export default function MapView({ year: theYear, onYear }: { year: string; onYear: (y: string) => void }) {
  const { currentTeacher, language, showToast, confirmDialog, semesters, activeSemester } = useApp()
  const ko = language === 'ko'
  const me = currentTeacher?.id || ''
  const p = usePlanner()
  const years = useMemo(() => { const ys = academicYears(semesters); if (activeSemester && !ys.includes(activeSemester.academic_year)) ys.unshift(activeSemester.academic_year); return ys }, [semesters, activeSemester])
  const yw = useMemo(() => yearWeeks(semesters, theYear), [semesters, theYear])
  // A half with no dates in Settings is not offered, and its tags are not shown.
  const terms = useMemo(() => termsFor(yw), [yw])
  const prevYear = years[years.indexOf(theYear) + 1] || ''
  const [open, setOpen] = useState<string | null>(null)        // a placement id
  const [placing, setPlacing] = useState<string | null>(null)  // a cell key
  const [copying, setCopying] = useState<string | null>(null)  // a cell key
  const [busy, setBusy] = useState<string | null>(null)
  const fail = (e: string | null) => { if (e) showToast(e); return !!e }
  const seriesOf = (b: CurriculumBook) => p.series.find(s => s.id === b.series_id)
  const label = (pl: CurriculumPlacement) => { const b = p.books.find(x => x.id === pl.book_id); return b ? bookName(b, seriesOf(b)) : '?' }
  const strandOf = (pl: CurriculumPlacement) => { const b = p.books.find(x => x.id === pl.book_id); return (b && seriesOf(b)?.strand) || 'other' }
  const masters = p.placements.filter(x => x.academic_year === theYear && x.is_master)
  const cellOf = (key: string) => { const [cls, g] = key.split('|'); return { cls, grade: Number(g) } }
  const activeKey = placing || copying || (open ? (() => { const pl = masters.find(x => x.id === open); return pl ? rowKey(pl.english_class, pl.grade) : null })() : null)
  // Bring the panel into view when it opens (it sits under its row, so this is usually a small nudge or nothing).
  const panelRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => { panelRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [activeKey, open])

  if (p.loading) return <Loading rows={5} />
  if (p.missing) return <p className="text-[length:calc(12.5px*var(--ts))] text-warn">{/* supabase/migration-curriculum-catalogue.sql, supabase/migration-curriculum-placements.sql */}{p.missing === 'catalogue' ? needsUpdate({ en: 'curriculum catalog', ko: '교재 목록' }, ko) : needsUpdate({ en: 'curriculum placements', ko: '교재 배치' }, ko)}</p>

  const TERM_TAG: Record<Term, string> = { spring: ko ? '봄' : 'Sp', fall: ko ? '가을' : 'F', year: ko ? '한 해' : 'Yr' }
  const showTags = terms.length > 1 || masters.some(x => !terms.includes(x.term))
  const chip = (pl: CurriculumPlacement) => {
    const book = p.books.find(b => b.id === pl.book_id)
    const se = book ? seriesOf(book) : undefined
    const on = open === pl.id
    const color = colorHex(se?.color || 'slate')
    return (
      <button key={pl.id} onClick={() => { setOpen(on ? null : pl.id); setPlacing(null); setCopying(null) }}
        className={`w-full flex items-center gap-1.5 rounded px-1.5 py-1 text-left border ${on ? 'border-ink bg-paper-2' : 'border-rule hover:border-rule-2 bg-surface'}`} style={{ borderLeft: `3px solid ${color}` }} title={`${label(pl)} · ${TERM_LABEL[pl.term].en}`}>
        <span className="font-display text-[length:calc(15px*var(--ts))] leading-none shrink-0" style={{ color }}>{levelShort(book?.level_number) || '·'}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-[length:calc(11.5px*var(--ts))] font-medium text-ink truncate">{se?.name || '?'}</span>
          <span className="block text-[length:calc(11.5px*var(--ts))] truncate text-ink-3">{book && levelShort(book.level_number) !== book.level_number ? book.level_number : ''}</span>
        </span>
        {showTags && <span className={`shrink-0 text-[length:calc(11.5px*var(--ts))] font-semibold px-1 rounded ${pl.term === 'year' ? 'bg-ink text-paper' : 'bg-paper-3 text-ink-2'}`}>{TERM_TAG[pl.term]}</span>}
      </button>
    )
  }

  // Last year's books for a cell (classes move up a grade in March: G3 looks at last year's G2, G1 at G1), and for each subject
  // with none yet this year, the book to offer: the next level, the one carried on, or for G1 the same again.
  const lastIn = (cls: string, grade: number, strand?: string) => lastYearFor(p.placements, cls, grade, prevYear, x => !strand || strandOf(x) === strand)
  const suggestionsFor = (cls: string, grade: number, mine: CurriculumPlacement[]) => {
    const all = lastIn(cls, grade).placements
    const strands = Array.from(new Set(all.map(strandOf))).filter(st => !mine.some(x => strandOf(x) === st))
    return strands.flatMap(st => {
      const last = lastIn(cls, grade, st).placements
      const b = suggestBook(grade, last, p.books.filter(x => x.status !== 'retired'))
      if (!b) return []
      const lead = grade === 1 ? (ko ? '작년과 같게' : 'Same as last year') : last.some(x => x.book_id === b.id) ? (ko ? '이어서' : 'Carry on') : (ko ? '다음 단계' : 'Next level')
      return [{ strand: st, book: b, text: `${lead}: ${bookName(b, seriesOf(b))}` }]
    })
  }
  const assignSuggestion = async (cls: string, grade: number, b: CurriculumBook) => {
    setBusy(`${cls}|${grade}|${b.id}`)
    const r = await assignBook({ book_id: b.id, english_class: cls, grade, academic_year: theYear, term: 'year' }, me, bookName(b, seriesOf(b)))
    if (!fail(r.error)) await p.reload()
    setBusy(null)
  }

  const opened = open ? masters.find(x => x.id === open) : undefined
  return (
    <div>
      <div className="flex items-end gap-3 flex-wrap mb-2">
        <label className="text-[length:calc(11.5px*var(--ts))] text-ink-3">{ko ? '학년도' : 'Year'}<br />
          <select value={theYear} onChange={e => { onYear(e.target.value); setOpen(null); setPlacing(null); setCopying(null) }} className={sel}>{(years.includes(theYear) ? years : [theYear, ...years]).map(y => <option key={y} value={y}>{y}</option>)}</select>
        </label>
        <span className="text-[length:calc(12px*var(--ts))] text-ink-3 pb-2">{terms.filter(t => t !== 'year').map(t => `${ko ? TERM_LABEL[t].ko : TERM_LABEL[t].en} ${yw[t as 'spring' | 'fall'].length}${ko ? '주' : ' wk'}`).join(' · ')} · {masters.length} {ko ? '개 배치' : masters.length === 1 ? 'book placed' : 'books placed'}</span>
      </div>
      <div className="mb-4"><PeriodsLine year={theYear} /></div>

      <div className="border border-rule rounded overflow-hidden bg-surface">
        <div className="grid border-b border-rule text-[length:calc(12px*var(--ts))] text-ink-2" style={{ gridTemplateColumns: `130px repeat(${GRADES.length}, minmax(0, 1fr))` }}>
          <div className="px-3 py-2">{ko ? '레벨' : 'Level'}</div>
          {GRADES.map(g => <div key={g} className="px-2 py-2 border-l border-rule">{ko ? `${g}학년` : `Grade ${g}`}</div>)}
        </div>
        {PLACED_ENGLISH_CLASSES.map(cls => (
          <Fragment key={cls}>
          <div className="grid border-b border-rule last:border-b-0" style={{ gridTemplateColumns: `130px repeat(${GRADES.length}, minmax(0, 1fr))` }}>
            <div className="px-3 py-2 flex items-start gap-2 pt-3">
              <span className="w-2.5 h-2.5 rounded-full mt-1 shrink-0" style={{ background: classDot(cls as any) }} />
              <span className="text-[length:calc(12.5px*var(--ts))] font-semibold text-ink">{cls}</span>
            </div>
            {GRADES.map(grade => {
              const key = rowKey(cls, grade)
              const mine = masters.filter(x => x.english_class === cls && x.grade === grade).sort((a, b) => TERMS.indexOf(a.term) - TERMS.indexOf(b.term))
              const active = activeKey === key
              return (
                <div key={key} className={`border-l border-rule p-1.5 flex flex-col gap-1 min-h-[64px] ${active ? 'bg-paper-2' : ''}`}>
                  {mine.map(chip)}
                  {(() => {
                    const last = lastIn(cls, grade).placements
                    return last.length > 0 && <span className="text-[length:calc(11.5px*var(--ts))] text-ink-3 leading-snug" title={ko ? '작년 교재' : 'Last year'}>{ko ? '작년' : 'Last year'}: {last.map(label).join(', ')}</span>
                  })()}
                  {suggestionsFor(cls, grade, mine).map(sg => (
                    <button key={sg.strand} onClick={() => assignSuggestion(cls, grade, sg.book)} disabled={!!busy} title={ko ? '눌러서 올해 이 교재로 배치' : 'Click to assign this book for the whole year'}
                      className="w-full rounded border-[1.5px] border-dashed px-1.5 py-1 text-left text-[length:calc(11.5px*var(--ts))] text-ink-2 hover:text-ink hover:bg-paper-2 disabled:opacity-50" style={{ borderColor: colorHex(seriesOf(sg.book)?.color || 'slate') }}>{busy === `${cls}|${grade}|${sg.book.id}` ? <Loader2 size={11} className="animate-spin inline" /> : sg.text}</button>
                  ))}
                  <div className="flex gap-1 mt-auto pt-0.5">
                    <button onClick={() => { setPlacing(placing === key ? null : key); setCopying(null); setOpen(null) }} className={`h-6 px-1.5 rounded text-[length:calc(11.5px*var(--ts))] inline-flex items-center gap-1 ${placing === key ? 'bg-ink text-paper' : 'text-ink-3 hover:text-ink hover:bg-paper-2'}`}><Plus size={10} />{ko ? '배치' : 'Place'}</button>
                    <button onClick={() => { setCopying(copying === key ? null : key); setPlacing(null); setOpen(null) }} className={`h-6 px-1.5 rounded text-[length:calc(11.5px*var(--ts))] inline-flex items-center ${copying === key ? 'bg-ink text-paper' : 'text-ink-3 hover:text-ink hover:bg-paper-2'}`} title={ko ? '다른 곳에서 복사' : 'Copy another grade\u2019s books here'}><Copy size={10} /></button>
                  </div>
                </div>
              )
            })}
          </div>
          {/* The opened book, or the place and copy forms, right under the row that was clicked. */}
          {(placing || copying || opened) && activeKey && cellOf(activeKey).cls === cls && (
        <div ref={panelRef} className="border-b border-rule bg-paper-2 p-3 flex flex-col gap-2">
          <p className="text-[length:calc(12px*var(--ts))] text-ink-2">{(() => { const k = activeKey ? cellOf(activeKey) : null; return k ? `${k.cls} · ${ko ? `${k.grade}학년` : `Grade ${k.grade}`}` : '' })()}</p>
          {placing && <PlaceForm terms={terms} p={p} ko={ko} me={me} cls={cellOf(placing).cls} grade={cellOf(placing).grade} year={theYear} existing={masters.filter(x => x.english_class === cellOf(placing).cls && x.grade === cellOf(placing).grade)} fail={fail} onDone={() => { setPlacing(null); p.reload() }} />}
          {copying && <CopyForm p={p} ko={ko} me={me} years={years} to={{ english_class: cellOf(copying).cls, grade: cellOf(copying).grade, academic_year: theYear }} fail={fail} onDone={() => { setCopying(null); p.reload() }} />}
          {opened && <PlacementCard terms={terms} pl={opened} p={p} ko={ko} label={label(opened)} fail={fail} confirmDialog={confirmDialog} onRemoved={() => setOpen(null)} />}
        </div>
          )}
          </Fragment>
        ))}
      </div>

      <p className="text-[length:calc(11.5px*var(--ts))] text-ink-3 mt-4 leading-relaxed">{ko ? '칩을 누르면 배치를 봅니다.' : `Click a chip to change its term or take it out.${showTags ? ' Sp and F are the spring and fall halves; Yr runs across both.' : ''} Pacing is set on Class plans.`}</p>
    </div>
  )
}

// ─── One book's placement ────────────────────────────────────────
export function PlacementCard({ pl, p, ko, label, fail, confirmDialog, onRemoved, terms = TERMS }: { terms?: Term[]; pl: CurriculumPlacement; p: Planner; ko: boolean; label: string; fail: (e: string | null) => boolean; confirmDialog: (o: { title: string; message: string; confirmLabel?: string }) => Promise<boolean>; onRemoved: () => void }) {
  const book = p.books.find(b => b.id === pl.book_id)
  const series = book ? p.series.find(s => s.id === book.series_id) : undefined
  const anthology = series?.kind === 'anthology'
  const remove = async () => {
    if (!await confirmDialog({ title: ko ? '배치 삭제' : 'Take this book out', message: ko ? `${label}을(를) ${pl.english_class} ${pl.grade}학년에서 뺍니다.` : `${label} comes out of ${pl.english_class} Grade ${pl.grade} for ${TERM_LABEL[pl.term].en.toLowerCase()} ${pl.academic_year}, with its list of ${anthology ? 'stories' : 'units'}.`, confirmLabel: ko ? '삭제' : 'Remove' })) return
    if (!fail(await deletePlacement(pl.id, label))) { onRemoved(); p.reload() }
  }
  return (
    <section className="border border-rule rounded bg-surface">
      <div className="flex items-center gap-3 px-4 py-3 flex-wrap">
        <span className="font-display text-[length:calc(26px*var(--ts))] leading-none min-w-8 text-center" style={{ color: colorHex(series?.color || 'slate') }}>{levelShort(book?.level_number) || '·'}</span>
        <div className="min-w-0">
          <p className="text-[length:calc(14px*var(--ts))] font-semibold text-ink">{label}</p>
          <p className="text-[length:calc(11.5px*var(--ts))] text-ink-3">{series ? (ko ? STRAND_LABEL[series.strand].ko : STRAND_LABEL[series.strand].en) : ''} · {ko ? 'Class plans에서 진도를 정합니다.' : 'Pacing is set on Class plans.'} <a href={`#plans?cls=${encodeURIComponent(pl.english_class)}&grade=${pl.grade}&year=${encodeURIComponent(pl.academic_year)}`} className="text-accent">{ko ? '학급 계획 열기' : 'Open Class plans'}</a></p>
        </div>
        <span className="flex-1" />
        <label className="text-[length:calc(11.5px*var(--ts))] text-ink-3 inline-flex items-center gap-1.5">{ko ? '목표일' : 'Aim to finish by'}
          <input type="date" value={pl.aim_date || ''} onChange={async e => { if (!fail(await setAimDate(pl.id, e.target.value || null, label))) p.reload() }} className={`${sel} w-[140px]`} />
        </label>
        <select value={pl.term} onChange={async e => { if (!fail(await updatePlacementTerm(pl.id, e.target.value as Term, label))) p.reload() }} className={sel}>
          {(terms.includes(pl.term) ? terms : [pl.term, ...terms]).map(t => <option key={t} value={t}>{ko ? TERM_LABEL[t].ko : TERM_LABEL[t].en}</option>)}
        </select>
        <button onClick={remove} className={btnS} aria-label="Remove this book"><Trash2 size={11} />{ko ? '배치 삭제' : 'Remove'}</button>
      </div>
    </section>
  )
}

// ─── Assign a book ───────────────────────────────────────────────
export function PlaceForm({ p, ko, me, cls, grade, year, existing, fail, onDone, terms = TERMS, initialBookId = '', initialTerm }: { terms?: Term[]; p: Planner; ko: boolean; me: string; cls: string; grade: number; year: string; existing: CurriculumPlacement[]; fail: (e: string | null) => boolean; onDone: () => void; initialBookId?: string; initialTerm?: Term }) {
  const [bookId, setBookId] = useState(initialBookId)
  const [term, setTerm] = useState<Term>(initialTerm && terms.includes(initialTerm) ? initialTerm : terms.includes('year') ? 'year' : terms[0])
  const [saving, setSaving] = useState(false)
  const choices = p.books.filter(b => b.status !== 'retired').map(b => ({ b, s: p.series.find(s => s.id === b.series_id) })).sort((x, y) => (x.s?.sort_order || 0) - (y.s?.sort_order || 0) || (x.s?.name || '').localeCompare(y.s?.name || '') || x.b.level_number.localeCompare(y.b.level_number, undefined, { numeric: true }))
  const chosen = choices.find(c => c.b.id === bookId)
  const dup = chosen && existing.some(e => e.book_id === chosen.b.id && (e.term === term || e.term === 'year' || term === 'year'))
  const save = async () => {
    if (!chosen) return
    setSaving(true)
    const r = await assignBook({ book_id: chosen.b.id, english_class: cls, grade, academic_year: year, term }, me, bookName(chosen.b, chosen.s))
    setSaving(false)
    if (!fail(r.error)) onDone()
  }
  return (
    <div className="flex items-end gap-3 flex-wrap">
      <span className="text-[length:calc(12.5px*var(--ts))] text-ink pb-2 font-medium">{cls} · {ko ? `${grade}학년` : `Grade ${grade}`}</span>
      <label className="text-[length:calc(11.5px*var(--ts))] text-ink-3">{ko ? '책' : 'Book'}<br />
        <select value={bookId} onChange={e => setBookId(e.target.value)} className={`${sel} min-w-[240px]`} autoFocus>
          <option value="">{ko ? '책 고르기…' : 'Pick a book…'}</option>
          {choices.map(({ b, s }) => <option key={b.id} value={b.id}>{bookName(b, s)}{s?.kind === 'anthology' ? (ko ? ' (선집)' : ' (anthology)') : ''}</option>)}
        </select>
      </label>
      <label className="text-[length:calc(11.5px*var(--ts))] text-ink-3">{ko ? '기간' : 'Term'}<br />
        <select value={term} onChange={e => setTerm(e.target.value as Term)} className={sel}>{terms.map(t => <option key={t} value={t}>{ko ? TERM_LABEL[t].ko : TERM_LABEL[t].en}</option>)}</select>
      </label>
      <span className="text-[length:calc(12px*var(--ts))] text-ink-3 pb-2">{dup && <span className="text-warn">{ko ? '이미 배치됨' : 'already placed for this term'}</span>}</span>
      <span className="flex-1" />
      <button onClick={save} disabled={!chosen || saving || !!dup} className={btnP}>{saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}{ko ? '배치' : 'Assign'}</button>
      <button onClick={onDone} className={btn}>{ko ? '취소' : 'Cancel'}</button>
    </div>
  )
}

export function CopyForm({ p, ko, me, years, to, fail, onDone }: { p: Planner; ko: boolean; me: string; years: string[]; to: { english_class: string; grade: number; academic_year: string }; fail: (e: string | null) => boolean; onDone: () => void }) {
  const { showToast } = useApp()
  const [from, setFrom] = useState({ english_class: to.english_class, grade: to.grade === 1 ? 2 : to.grade - 1, academic_year: to.academic_year })
  const [saving, setSaving] = useState(false)
  const n = p.placements.filter(x => x.english_class === from.english_class && x.grade === from.grade && x.academic_year === from.academic_year && x.is_master).length
  const same = from.english_class === to.english_class && from.grade === to.grade && from.academic_year === to.academic_year
  const go = async () => {
    setSaving(true)
    const r = await copyPlacements(from, to, p.placements, p.pacing, me)
    setSaving(false)
    if (!fail(r.error)) { showToast(ko ? `${r.copied}개 복사됨` : `${r.copied} books copied`); onDone() }
  }
  return (
    <div className="flex items-end gap-3 flex-wrap">
      <span className="text-[length:calc(12.5px*var(--ts))] text-ink-2 pb-2">{ko ? '복사 원본:' : 'Copy the books of'}</span>
      <select value={from.english_class} onChange={e => setFrom({ ...from, english_class: e.target.value })} className={sel}>{PLACED_ENGLISH_CLASSES.map(c => <option key={c} value={c}>{c}</option>)}</select>
      <select value={from.grade} onChange={e => setFrom({ ...from, grade: Number(e.target.value) })} className={sel}>{GRADES.map(g => <option key={g} value={g}>Grade {g}</option>)}</select>
      <select value={from.academic_year} onChange={e => setFrom({ ...from, academic_year: e.target.value })} className={sel}>{years.map(y => <option key={y} value={y}>{y}</option>)}</select>
      <span className="text-[length:calc(12.5px*var(--ts))] text-ink-2 pb-2">{ko ? `→ ${to.english_class} ${to.grade}학년` : `into ${to.english_class} Grade ${to.grade}`} <span className="text-ink-3">({n} {ko ? '개' : n === 1 ? 'book' : 'books'}{same ? (ko ? ', 같은 곳' : ', the same place') : ''})</span></span>
      <span className="flex-1" />
      <button onClick={go} disabled={saving || !n || same} className={btnP}>{saving ? <Loader2 size={13} className="animate-spin" /> : <Copy size={13} />}{ko ? '복사' : 'Copy'}</button>
      <button onClick={onDone} className={btn}>{ko ? '취소' : 'Cancel'}</button>
    </div>
  )
}
