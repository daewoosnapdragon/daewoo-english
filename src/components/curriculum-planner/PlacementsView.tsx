'use client'

import Loading from '@/components/brand/Loading'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '@/lib/context'
import { GRADES, PLACED_ENGLISH_CLASSES } from '@/types'
import { classDot } from '@/lib/utils'
import { STRAND_LABEL, bookName, colorHex, levelShort, type CurriculumBook, type Strand } from '@/lib/curriculumCore'
import { TERMS, TERM_LABEL, academicYears, planModules, planModuleKeys, termsFor, yearWeeks, type CurriculumPlacement, type Term } from '@/lib/curriculumPacing'
import { copyPlacements, deletePlacement, setAimDate, updatePlacementTerm } from '@/lib/curriculumPlacementsData'
import { usePlanner, type Planner } from './usePlanner'
import PeriodsLine from './PeriodsLine'
import { Copy, Loader2, Plus, Trash2 } from 'lucide-react'
import BookLadderModal from './BookLadderModal'
import { needsUpdate, partNeedsUpdate } from '@/lib/dbUpdate'
import { canSeeAdminJobs } from '@/lib/adminAuth'
import { approveClass, classSnapshot, fetchApprovals, snapshotDiff, unapproveClass, type ClassApproval } from '@/lib/classApproval'
import { conflictText, findConflicts } from '@/lib/classConflicts'

// ─── Books by class: every class's books at a glance (everyone edits) ────────────────
// One grid for the year: a row per level, a column per grade, each book as a
// chip. Assigning a book is a book and a term; its units are paced on Class
// plans. + Place opens the book ladder (last year, next, jump 2 and the
// classes either side). Copy brings another grade's books over. A chip
// that clashes with the classes either side or last year is flagged in amber;
// flags never block anything.

const sel = 'h-8 px-2 bg-surface border border-rule-2 rounded text-[length:calc(12.5px*var(--ts))] text-ink'
const btn = 'h-8 px-3 rounded border border-rule-2 text-[length:calc(12.5px*var(--ts))] text-ink-2 hover:text-ink disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap'
const btnP = 'h-8 px-3.5 rounded bg-accent text-white text-[length:calc(12.5px*var(--ts))] font-semibold hover:bg-accent-hover disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap'
const btnSBase = 'h-7 px-2 rounded border text-[length:calc(11.5px*var(--ts))] disabled:opacity-40 inline-flex items-center gap-1 whitespace-nowrap'
const btnS = `${btnSBase} border-rule-2 text-ink-2 hover:text-ink`
const num = (n: number) => Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10)
const rowKey = (cls: string, grade: number) => `${cls}|${grade}`
// Each class row has one line per subject, in this order, so a subject's books sit level across the grades.
const LANE_ORDER: Strand[] = ['reading', 'phonics', 'speaking', 'writing', 'grammar', 'other']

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
  const fail = (e: string | null) => { if (e) showToast(e); return !!e }
  const seriesOf = (b: CurriculumBook) => p.series.find(s => s.id === b.series_id)
  const label = (pl: CurriculumPlacement) => { const b = p.books.find(x => x.id === pl.book_id); return b ? bookName(b, seriesOf(b)) : '?' }
  const masters = p.placements.filter(x => x.academic_year === theYear && x.is_master)
  const strandOf = (pl: CurriculumPlacement): Strand => { const b = p.books.find(x => x.id === pl.book_id); return (b && seriesOf(b)?.strand) || 'other' }
  const cellOf = (key: string) => { const [cls, g] = key.split('|'); return { cls, grade: Number(g) } }
  const activeKey = placing || copying || (open ? (() => { const pl = masters.find(x => x.id === open); return pl ? rowKey(pl.english_class, pl.grade) : null })() : null)
  // Bring the panel into view when it opens (it sits under its row, so this is usually a small nudge or nothing).
  const panelRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => { panelRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [activeKey, open])

  // Approvals for the year shown. Hooks stay above the early returns. Buttons and the approval line show only
  // once status is 'ok' for this year; a refetch keeps the old data until its reply; a year change clears it.
  type ApprovalsState = { year: string; status: 'loading' | 'ok' | 'error' | 'missing'; data: ClassApproval[] }
  const [approvals, setApprovals] = useState<ApprovalsState>({ year: theYear, status: 'loading', data: [] })
  const [approvalsTick, setApprovalsTick] = useState(0)
  const [approving, setApproving] = useState<string | null>(null) // a class
  const canApprove = canSeeAdminJobs(currentTeacher)
  const snapshotNow = useRef<(cls: string) => ReturnType<typeof classSnapshot>>(() => [])
  useEffect(() => {
    let live = true
    setApprovals(a => a.year === theYear ? a : { year: theYear, status: 'loading', data: [] })
    fetchApprovals(theYear).then(r => {
      if (!live) return
      setApprovals({ year: theYear, status: r.missing ? 'missing' : r.error ? 'error' : 'ok', data: r.data })
    })
    return () => { live = false }
  }, [theYear, approvalsTick])

  if (p.loading) return <Loading rows={5} />
  if (p.missing) return <p className="text-[length:calc(12.5px*var(--ts))] text-warn">{/* supabase/migration-curriculum-catalogue.sql, supabase/migration-curriculum-placements.sql */}{p.missing === 'catalogue' ? needsUpdate({ en: 'curriculum catalog', ko: '교재 목록' }, ko) : needsUpdate({ en: 'curriculum placements', ko: '교재 배치' }, ko)}</p>

  const TERM_TAG: Record<Term, string> = { spring: ko ? '봄' : 'Sp', fall: ko ? '가을' : 'F', year: ko ? '한 해' : 'Yr' }
  // Clashes with the classes either side and last year, for this year's placements (plain const: no hooks after the early returns).
  const modulesOf = (pl: CurriculumPlacement) => { const b = p.books.find(x => x.id === pl.book_id); const s = b ? seriesOf(b) : undefined; return s?.kind === 'anthology' ? planModuleKeys(p.pacing.filter(r => r.placement_id === pl.id), p.units) : [] }
  const flags = findConflicts({
    placements: p.placements, year: theYear, prevYear, books: p.books, series: p.series,
    modulesOf,
  })
  const bookNameOf = (id: string) => { const b = p.books.find(x => x.id === id); return b ? bookName(b, seriesOf(b)) : '?' }
  const approvalsLoaded = approvals.year === theYear && approvals.status === 'ok'
  const approvalsMissing = approvals.year === theYear && approvals.status === 'missing'
  const approvalsFailed = approvals.year === theYear && approvals.status === 'error'
  // Read at click time, after any dialog, so a change made while it was open is what gets saved.
  snapshotNow.current = (cls: string) => classSnapshot(cls, theYear, p.placements, modulesOf, bookNameOf)
  const fmtDate = (iso: string) => { const d = new Date(iso); if (isNaN(d.getTime())) return ''; return ko ? `${d.getMonth() + 1}월 ${d.getDate()}일` : `${d.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]}` }
  const approveOrUndo = async (cls: string, mode: 'approve' | 'unapprove', flagCount: number) => {
    if (!currentTeacher || approving) return
    setApproving(cls)
    try {
      if (mode === 'unapprove') {
        if (!await confirmDialog({ title: ko ? `${cls} ${theYear} 승인을 취소할까요?` : `Unapprove ${cls} ${theYear}?`, message: ko ? '승인 표시만 지워지고 교재 배치는 그대로입니다.' : 'This only clears the approval. The books stay as they are.', confirmLabel: ko ? '승인 취소' : 'Unapprove' })) return
        if (fail(await unapproveClass(cls, theYear))) return
      } else {
        if (flagCount > 0 && !await confirmDialog({ title: ko ? '그래도 승인할까요?' : 'Approve anyway?', message: ko ? `${cls}에 겹침 ${flagCount}건이 있습니다.` : `${cls} has ${flagCount} ${flagCount === 1 ? 'flag' : 'flags'} on its books.`, confirmLabel: ko ? '승인' : 'Approve' })) return
        if (fail(await approveClass(cls, theYear, snapshotNow.current(cls), { id: currentTeacher.id, name: currentTeacher.name }))) return
      }
      setApprovalsTick(t => t + 1)
    } finally { setApproving(null) }
  }
  const showTags = terms.length > 1 || masters.some(x => !terms.includes(x.term))
  const chip = (pl: CurriculumPlacement) => {
    const book = p.books.find(b => b.id === pl.book_id)
    const se = book ? seriesOf(book) : undefined
    const on = open === pl.id
    const color = colorHex(se?.color || 'slate')
    const fl = flags.get(pl.id) || []
    const flagLines = fl.map(c => conflictText(c, pl.grade, bookNameOf, ko))
    // An anthology (Into Reading) shows which modules are on its plan; other books show their full level when the mark shortens it.
    const mods = se?.kind === 'anthology' ? planModules(p.pacing.filter(r => r.placement_id === pl.id), p.units) : ''
    const sub = se?.kind === 'anthology' ? (mods || (ko ? '모듈 아직 없음' : 'no modules yet')) : book && levelShort(book.level_number) !== book.level_number ? book.level_number : ''
    return (
      <button key={pl.id} onClick={() => { setOpen(on ? null : pl.id); setPlacing(null); setCopying(null) }}
        className={`w-full flex items-center gap-1.5 rounded px-1.5 py-1 text-left border ${on ? 'border-ink bg-paper-2' : fl.length ? 'border-warn bg-surface' : 'border-rule hover:border-rule-2 bg-surface'}`} style={{ borderLeft: `3px solid ${color}` }} title={`${label(pl)}${mods ? ` · ${mods}` : ''} · ${TERM_LABEL[pl.term].en}${flagLines.length ? `\n${flagLines.join('\n')}` : ''}`}>
        <span className="font-display text-[length:calc(15px*var(--ts))] leading-none shrink-0" style={{ color }}>{levelShort(book?.level_number) || '·'}</span>
        {/* One line, so every chip is the same height and a subject's books stay level across the grades. */}
        <span className="min-w-0 flex-1 truncate text-[length:calc(11.5px*var(--ts))]">
          <span className="font-medium text-ink">{se?.name || '?'}</span>
          {sub && <span className={mods ? 'text-ink-2 font-medium' : 'text-ink-3'}> {sub}</span>}
        </span>
        {fl.length > 0 && <span className="shrink-0 text-warn font-bold text-[length:calc(11.5px*var(--ts))]" aria-label={ko ? '겹침 있음' : 'clash'}>!</span>}
        {showTags && <span className={`shrink-0 text-[length:calc(11.5px*var(--ts))] font-semibold px-1 rounded ${pl.term === 'year' ? 'bg-ink text-paper' : 'bg-paper-3 text-ink-2'}`}>{TERM_TAG[pl.term]}</span>}
      </button>
    )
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

      {/* supabase/migration-curriculum-class-approvals.sql */}
      {approvalsMissing && canApprove && <p className="text-[length:calc(12.5px*var(--ts))] text-warn mb-2">{partNeedsUpdate({ en: 'Approving', ko: '승인' }, { en: 'class approvals', ko: '반 승인' }, ko)}</p>}
      {approvalsFailed && canApprove && <p className="text-[length:calc(12px*var(--ts))] text-ink-3 mb-2">{ko ? '승인 정보를 불러오지 못했습니다' : 'Approvals didn\u2019t load'}</p>}
      <div className="border border-rule rounded overflow-hidden bg-surface">
        <div className="grid border-b border-rule text-[length:calc(12px*var(--ts))] text-ink-2" style={{ gridTemplateColumns: `130px repeat(${GRADES.length}, minmax(0, 1fr))` }}>
          <div className="px-3 py-2">{ko ? '레벨' : 'Level'}</div>
          {GRADES.map(g => <div key={g} className="px-2 py-2 border-l border-rule">{ko ? `${g}학년` : `Grade ${g}`}</div>)}
        </div>
        {PLACED_ENGLISH_CLASSES.map(cls => (
          <Fragment key={cls}>
          {(() => {
            // The subjects this class has any book in this year: one grid row each, then a row for + Place and Copy.
            const row = masters.filter(x => x.english_class === cls)
            const lanes = LANE_ORDER.filter(st => row.some(x => strandOf(x) === st))
            const snapshot = classSnapshot(cls, theYear, p.placements, modulesOf, bookNameOf)
            const approved = !approvalsLoaded ? undefined : approvals.data.find(a => a.english_class === cls && a.academic_year === theYear)
            const diff = approved ? snapshotDiff(approved.snapshot, snapshot, ko) : []
            const flagCount = row.reduce((n, x) => n + (flags.get(x.id) || []).length, 0)
            const small = 'text-[length:calc(11.5px*var(--ts))]'
            const btn = `h-6 px-1.5 rounded ${small} inline-flex items-center text-ink-3 hover:text-ink hover:bg-paper-2 disabled:opacity-50`
            return (
          <div className="grid border-b border-rule last:border-b-0" style={{ gridTemplateColumns: `130px repeat(${GRADES.length}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${lanes.length}, auto) 1fr` }}>
            <div className="px-3 py-2 flex items-start gap-2 pt-3" style={{ gridRow: `1 / span ${lanes.length + 1}` }}>
              <span className="w-2.5 h-2.5 rounded-full mt-1 shrink-0" style={{ background: classDot(cls as any) }} />
              <div className="min-w-0 flex flex-col gap-0.5 items-start">
                <span className="text-[length:calc(12.5px*var(--ts))] font-semibold text-ink">{cls}</span>
                {approved && diff.length === 0 && <span className={`${small} text-ink-3`}><span className="text-good">{'\u2713'}</span> {ko ? `승인됨 · ${approved.approved_by_name} · ${fmtDate(approved.approved_at)}` : `Approved \u00b7 ${approved.approved_by_name} \u00b7 ${fmtDate(approved.approved_at)}`}</span>}
                {approved && diff.length > 0 && (
                  <>
                    <span className={`${small} text-warn`}>{ko ? '승인 후 바뀜' : 'Changed since approved'}</span>
                    {diff.slice(0, 6).map((d, i) => <span key={i} className={`${small} text-ink-3 leading-snug`}>{d}</span>)}
                    {diff.length > 6 && <span className={`${small} text-ink-3`}>{ko ? `외 ${diff.length - 6}건` : `+${diff.length - 6} more`}</span>}
                  </>
                )}
                {canApprove && approvalsLoaded && (
                  <span className="flex items-center gap-1 flex-wrap">
                    {approved && (
                      <button onClick={() => approveOrUndo(cls, 'unapprove', flagCount)} disabled={approving === cls} className={btn}>{ko ? '승인 취소' : 'Unapprove'}</button>
                    )}
                    {!(approved && diff.length === 0) && (
                      <button onClick={() => approveOrUndo(cls, 'approve', flagCount)} disabled={approving === cls} className={btn}>{ko ? '승인' : 'Approve'}</button>
                    )}
                  </span>
                )}
              </div>
            </div>
            {GRADES.map((grade, gi) => {
              const key = rowKey(cls, grade)
              const mine = row.filter(x => x.grade === grade).sort((a, b) => TERMS.indexOf(a.term) - TERMS.indexOf(b.term))
              const active = activeKey === key
              const cell = `border-l border-rule px-1.5 ${active ? 'bg-paper-2' : ''}`
              return (
                <Fragment key={key}>
                  {lanes.map((st, li) => (
                    <div key={st} className={`${cell} pt-1.5 flex flex-col gap-1`} style={{ gridColumn: gi + 2, gridRow: li + 1 }}>
                      {mine.filter(x => strandOf(x) === st).map(chip)}
                    </div>
                  ))}
                  <div className={`${cell} pb-1.5 pt-1 flex gap-1 items-end ${lanes.length ? '' : 'min-h-[64px]'}`} style={{ gridColumn: gi + 2, gridRow: lanes.length + 1 }}>
                    <button onClick={() => { setPlacing(placing === key ? null : key); setCopying(null); setOpen(null) }} className={`h-6 px-1.5 rounded text-[length:calc(11.5px*var(--ts))] inline-flex items-center gap-1 ${placing === key ? 'bg-ink text-paper' : 'text-ink-3 hover:text-ink hover:bg-paper-2'}`}><Plus size={10} />{ko ? '배치' : 'Place'}</button>
                    <button onClick={() => { setCopying(copying === key ? null : key); setPlacing(null); setOpen(null) }} className={`h-6 px-1.5 rounded text-[length:calc(11.5px*var(--ts))] inline-flex items-center ${copying === key ? 'bg-ink text-paper' : 'text-ink-3 hover:text-ink hover:bg-paper-2'}`} title={ko ? '다른 곳에서 복사' : 'Copy another grade\u2019s books here'}><Copy size={10} /></button>
                  </div>
                </Fragment>
              )
            })}
          </div>
            )
          })()}
          {/* The opened book, or the copy form, right under the row that was clicked. */}
          {(copying || opened) && activeKey && cellOf(activeKey).cls === cls && (
        <div ref={panelRef} className="border-b border-rule bg-paper-2 p-3 flex flex-col gap-2">
          <p className="text-[length:calc(12px*var(--ts))] text-ink-2">{(() => { const k = activeKey ? cellOf(activeKey) : null; return k ? `${k.cls} · ${ko ? `${k.grade}학년` : `Grade ${k.grade}`}` : '' })()}</p>
          {copying && <CopyForm p={p} ko={ko} me={me} years={years} to={{ english_class: cellOf(copying).cls, grade: cellOf(copying).grade, academic_year: theYear }} fail={fail} onDone={() => { setCopying(null); p.reload() }} />}
          {opened && <PlacementCard terms={terms} pl={opened} p={p} ko={ko} label={label(opened)} fail={fail} confirmDialog={confirmDialog} onRemoved={() => setOpen(null)} />}
        </div>
          )}
          </Fragment>
        ))}
      </div>

      <p className="text-[length:calc(11.5px*var(--ts))] text-ink-3 mt-4 leading-relaxed">{ko ? '칩을 누르면 배치를 봅니다.' : `Click a chip to change its term or take it out.${showTags ? ' Sp and F are the spring and fall halves; Yr runs across both.' : ''} Pacing is set on Class plans.`}</p>
      {placing && <BookLadderModal key={placing} p={p} ko={ko} me={me} cls={cellOf(placing).cls} grade={cellOf(placing).grade} year={theYear} prevYear={prevYear} terms={terms} fail={fail} onClose={() => setPlacing(null)} />}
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
