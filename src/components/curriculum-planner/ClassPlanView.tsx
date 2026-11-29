'use client'

import Loading from '@/components/brand/Loading'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '@/lib/context'
import { GRADES, PLACED_ENGLISH_CLASSES } from '@/types'
import { classDot, getKSTDateString } from '@/lib/utils'
import { STRANDS, STRAND_LABEL, bookName, bookTone, isOwnSeries, shownBookName, splitUnitTitle, type CurriculumBook, type CurriculumSeries, type Strand } from '@/lib/curriculumCore'
import { TERM_LABEL, academicYears, addDays, aimWeek, mondayOf, masterRows, placementLength, reviewOf, sectionEnds, sectionKey, todayPosition, totalWeeks, viewShift, type CurriculumPlacement, type Term } from '@/lib/curriculumPacing'
import { schoolWeekLabels } from '@/lib/classDrift'
import { changedWeeks, classKey, spreadEvenly, columnOfTeaching, levelForAll, levelTestDates, moduleGroups, pickLabel, pullEnd, slideBar, snapDelta, teachingAtColumn, teachingAtColumnOpen, tradeBars, unitAt, unitLabels, type Grain } from '@/lib/yearPlan'
import { followOnStarts, hasSections, lineStop, monthLabelCols, othersOnBook, sectionRuns, sparseWeekCols, zoomWindow } from '@/lib/classPlan'
import { MY_UNITS, offerPacingUndo, patchMasterRows, setReviewWeeks, takeBookOff } from '@/lib/curriculumPlacementsData'
import { needsUpdate } from '@/lib/dbUpdate'
import { usePlanner } from './usePlanner'
import { useClassDrift, type Hol } from './useClassDrift'
import UnitPanel from './UnitPanel'
import PlanSidebar, { SIDEBAR_GRADE_KEY } from './PlanSidebar'
import { Columns3, Loader2, RotateCcw, Trash2 } from 'lucide-react'
import { lineOrderKey, placementRank } from '@/lib/bookLadder'

// ─── Class plans: the one pacing screen ──────────────────────────────────
// One class at a time (the class pills, or the ← → keys), every grade a section
// that folds to a strip of its books. An open grade has a line per subject
// with its books across the year; books on one line follow on (each starts
// where the one before it ends, in the order they were assigned). Year shows
// spring and fall (a half with no dates in Settings is assumed and shaded);
// Spring or Fall zooms to that half with week dates (Year numbers Week 1, 5, 9...). Into Reading by module,
// phonics by pattern (by section in Year view), level tests as dashed lines tagged with the unit each
// book is on, aim dates as flags, and overflow past the term or year in red.
// The class's own teacher, admin and head teachers drag bars; each edge moves one
// thing: a book's end stretches or squeezes its last bar only, the line between
// two bars trades time between those two, and sliding a bar trades it between the
// bars either side, so the bars after (and the book's end) stay put. Everyone else
// sees it read-only. Books are assigned on Books by class.
// In Year view a phonics book is drawn a bar per section: a section's units share
// its change and may become half weeks. Drags move in whole weeks (Into Reading
// stories may stay in half weeks); an edge within ¾ of a week of the semester break
// (a year book) or of the term end lands exactly on it. The header counts Week 1, 2… per term. Each book is drawn from where the
// class is (its latest unit in Lesson Plans, or a We're on this now tap): drawn
// only, never saved; the units before it are not dragged.
// Design: docs/superpowers/specs/2026-11-29-class-plans-one-screen-design.md,
// docs/superpowers/specs/2026-11-29-class-plans-drift-design.md

const sel = 'h-8 px-2 bg-surface border border-rule-2 rounded text-[length:calc(12.5px*var(--ts))] text-ink'
const btnBase = 'h-8 px-2.5 rounded border text-[length:calc(12.5px*var(--ts))] inline-flex items-center gap-1.5 whitespace-nowrap'
const btn = `${btnBase} border-rule-2 text-ink-2 hover:text-ink`
const num = (n: number) => Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10)
const fmtDay = (iso: string) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const fmtMonth = (iso: string) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })
/** The table's columns: one label column (the grade's header, or a line's subject over its books), then the year. */
const COLS = 'minmax(170px, 190px) minmax(480px, 1fr)'
/** In Year view only every this-many-th week is numbered (Week 1, 5, 9... per term), and no month name sits closer than MONTH_GAP columns to the one before. */
const YEAR_WEEK_EVERY = 4
const MONTH_GAP = 3
const TRACK_PAD = 80          // right of the last week: room for a long book's handle
const TALL_ROW = 116          // a phonics row with many units: room for a pattern written up its bar
const STRIP = 6               // a folded grade: one strip this tall per book, a line per subject
const ZOOM_KEY = 'classplan-zoom'
const OTHERS_KEY = 'classplan-others'
const OTHER_H = 16            // a row of another class on the same book
const openKey = (cls: string) => `classplan-open:${cls}`
type Zoom = 'year' | 'spring' | 'fall'
const ZOOMS: Zoom[] = ['year', 'spring', 'fall']
const sumOf = (a: number[]) => a.reduce((x, y) => x + y, 0)
/** Today in this browser's own time zone, YYYY-MM-DD. */
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
/** Ruler for bar labels: the width of a label in the bars' own type. */
const ctx2d = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null
const textWidth = (t: string, px: number) => { if (!ctx2d) return t.length * px * 0.6; ctx2d.font = `600 ${px}px ${getComputedStyle(document.body).fontFamily}`; return ctx2d.measureText(t).width }
/** "Into Reading" → "IR", "Science of Reading" → "SoR", "Hand in Hand" → "HiH". */
const initials = (name: string) => name.split(/\s+/).filter(Boolean).map(w => /^(of|in|and|the)$/i.test(w) ? w[0].toLowerCase() : w[0].toUpperCase()).join('')

/** A drag in progress: where the pointer and the grabbed edge (col0) were when it started, the width of the lane it is measured against, and the zoom's window width in columns (wc).
 *  `w0` is the book's weeks as drawn (re-anchored when the class has moved). `k`: where the class is (end), or the first unit of the bar before a line or slid; `to`: that bar's last unit.
 *  `bar`: the bar the drag changes (the last bar from where the class is for an end, the bar before a line, or the bar slid), `prev`/`next` the bars either side that give or take the time,
 *  each with its Grain. `anth`: an Into Reading book, whose stories may stay in half weeks. `group`: the bar is a module, or a section drawn as one bar in Year view.
 *  `edges`: where the moved edges were, in teaching weeks; `targets`: where they snap (the semester break, the term-end stop).
 *  `room`: how far the book may grow before it (or a book after it on its line) runs past its term's end, and `stopBy` that book; `over`: how far the book already runs past its own. */
interface Drag { plId: string; kind: 'end' | 'div' | 'move'; k: number; to?: number; w0: number[]; grade: number; x0: number; col0: number; width: number; wc: number; anth: boolean; group: boolean; room: number; stopBy: string; over: number
  bar: [number, number]; prev: [number, number] | null; next: [number, number] | null; gBar: Grain; gPrev: Grain; gNext: Grain; edges: number[]; targets: number[]
  /** End grip only: the units after `bar`, hidden past the term end (they give their slack first when the book is squeezed), and their Grain. */
  tail?: [number, number] | null; gTail?: Grain }
/** A bar: a unit, a module of an anthology, or (Year view) a section of a phonics book. `labels` longest first; bars of one `kind` (Unit n, SL n) take the same form across a row. */
interface Seg { key: string; labels: string[]; kind: 'free' | 'unit' | 'sl' | 'mod' | 'sec'; alt: boolean; title: string; from: number; to: number }
type Row = { key: string; grade: number; strand: Strand }

/** The class, grade and year a link asks for: #plans?cls=Daisy&grade=2&year=2027-2028 (All classes this week's "Open plan"). */
function readLink(): { cls?: string; grade?: number; year?: string } {
  if (typeof window === 'undefined') return {}
  const [path, q] = (window.location.hash || '').replace(/^#/, '').split('?')
  if (!q || (path !== 'plans' && path !== 'year')) return {}
  const sp = new URLSearchParams(q)
  return { cls: sp.get('cls') || undefined, grade: Number(sp.get('grade')) || undefined, year: sp.get('year') || undefined }
}
/** The grades left open for a class in this browser, or null on a first visit. */
function readOpen(cls: string): number[] | null {
  try {
    const v = JSON.parse(localStorage.getItem(openKey(cls)) || 'null')
    return Array.isArray(v) ? v.filter(g => (GRADES as number[]).includes(g)) : null
  } catch { return null }
}
function writeOpen(cls: string, grades: number[]) { try { localStorage.setItem(openKey(cls), JSON.stringify(grades)) } catch { /* private mode */ } }

export default function ClassPlanView({ year, onYear }: { year: string; onYear: (y: string) => void }) {
  const { currentTeacher, language, semesters, activeSemester, showToast, confirmDialog, sp } = useApp()
  const ko = language === 'ko'
  const p = usePlanner()
  const canManage = currentTeacher?.role === 'admin' || !!currentTeacher?.is_head_teacher
  const today = getKSTDateString()
  const ownClass = currentTeacher && (PLACED_ENGLISH_CLASSES as string[]).includes(currentTeacher.english_class) ? currentTeacher.english_class : PLACED_ENGLISH_CLASSES[0]
  const theYear = year
  const years = useMemo(() => {
    const ys = academicYears(semesters)
    if (activeSemester && !ys.includes(activeSemester.academic_year)) ys.unshift(activeSemester.academic_year)
    if (theYear && !ys.includes(theYear)) ys.unshift(theYear)
    return ys
  }, [semesters, activeSemester, theYear])

  const [cls, setCls] = useState<string>(ownClass)
  // A teacher changes their own class's plan; admin and head teachers any class. Everyone can look.
  const canEdit = canManage || currentTeacher?.english_class === cls
  const [zoom, setZoom] = useState<Zoom>(() => { try { const z = localStorage.getItem(ZOOM_KEY); return (ZOOMS as string[]).includes(z || '') ? z as Zoom : 'year' } catch { return 'year' } })
  useEffect(() => { try { localStorage.setItem(ZOOM_KEY, zoom) } catch { /* private mode */ } }, [zoom])

  // Other classes on the books of this class: a switch, remembered in this browser.
  const [others, setOthers] = useState<boolean>(() => { try { return localStorage.getItem(OTHERS_KEY) === '1' } catch { return false } })
  useEffect(() => { try { localStorage.setItem(OTHERS_KEY, others ? '1' : '0') } catch { /* private mode */ } }, [others])
  // The unit or module whose details are open, under its grade's section.
  const [openBar, setOpenBar] = useState<{ plId: string; ids: string[]; grade: number } | null>(null)
  // Keyed by the rows it covers, not their positions: closes when its first row is gone (taken off, or changed by someone else).
  useEffect(() => { if (openBar && !masterRows(p.pacing, openBar.plId).some(x => x.id === openBar.ids[0])) setOpenBar(null) }, [p.pacing, openBar])

  // Which grades are open, per class, remembered in this browser; every grade on a first visit.
  const [openMap, setOpenMap] = useState<Record<string, number[]>>({})
  const openGrades = openMap[cls] ?? readOpen(cls) ?? [...GRADES]
  // The sidebar's grade follows the last grade section opened; remembered in this browser.
  const [sbGrade, setSbGrade] = useState<number>(() => { try { const g = Number(localStorage.getItem(SIDEBAR_GRADE_KEY)); return (GRADES as number[]).includes(g) ? g : GRADES[0] } catch { return GRADES[0] } })
  const pickSbGrade = (g: number) => { setSbGrade(g); try { localStorage.setItem(SIDEBAR_GRADE_KEY, String(g)) } catch { /* private mode */ } }
  const toggleGrade = (g: number) => {
    if (!openGrades.includes(g)) pickSbGrade(g)
    const next = GRADES.filter(x => x === g ? !openGrades.includes(g) : openGrades.includes(x))
    setOpenMap(m => ({ ...m, [cls]: next })); writeOpen(cls, next)
  }
  // A link (#plans?cls=&grade=&year=) opens on its class and year with that grade's section open.
  const clsRef = useRef(cls); clsRef.current = cls
  const onYearRef = useRef(onYear); onYearRef.current = onYear
  const pickRef = useRef(pickSbGrade); pickRef.current = pickSbGrade
  useEffect(() => {
    const apply = () => {
      const l = readLink()
      if (l.year) onYearRef.current(l.year)
      const c = l.cls && (PLACED_ENGLISH_CLASSES as string[]).includes(l.cls) ? l.cls : clsRef.current
      if (c !== clsRef.current) setCls(c)
      const g = l.grade
      if (g && (GRADES as number[]).includes(g)) pickRef.current(g)
      if (g && (GRADES as number[]).includes(g)) setOpenMap(m => {
        const now = m[c] ?? readOpen(c) ?? [...GRADES]
        if (now.includes(g)) return m
        const next = GRADES.filter(x => x === g || now.includes(x))
        writeOpen(c, next)
        return { ...m, [c]: next }
      })
    }
    apply(); window.addEventListener('hashchange', apply); return () => window.removeEventListener('hashchange', apply)
  }, [])

  // The drag's draft (declared here so the drawn lines below follow it live).
  const [draft, setDraftState] = useState<{ id: string; weeks: number[] } | null>(null)
  const draftRef = useRef<{ id: string; weeks: number[] } | null>(null)
  const setDraft = (d: { id: string; weeks: number[] } | null) => { draftRef.current = d; setDraftState(d) }
  // The year's weeks (both halves always: a half with no dates in Settings is assumed, and shaded), each grade's holiday weeks,
  // where the class is (linked lesson-plan rows and taps) and each book's drawn line: shared with Lesson Plans.
  const drift = useClassDrift(p, cls, theYear, { draft })
  const { yw, assumed, weeks, hol, anchorOf, drawnOn, drawnOf } = drift
  const N = weeks.length
  const springCols = yw.spring.length
  // The zoom is a window over the year's columns; all the maths stays in year columns.
  const { c0, c1 } = zoomWindow(zoom, springCols, N)
  const WC = Math.max(1, c1 - c0)

  // Level tests: the end of each grading period, as a column of the year.
  const pins = useMemo(() => levelTestDates(semesters, theYear).map(t => {
    const i = weeks.findIndex(w => t.date >= w.monday && t.date <= addDays(w.monday, 6))
    return i >= 0 ? { ...t, col: i + 1 } : null
  }).filter((x): x is { label: string; date: string; col: number } => !!x), [semesters, theYear, weeks])

  const seriesOf = (b: CurriculumBook | undefined): CurriculumSeries | undefined => b ? p.series.find(s => s.id === b.series_id) : undefined
  const bookOf = (pl: CurriculumPlacement) => p.books.find(b => b.id === pl.book_id)
  const strandOf = (pl: CurriculumPlacement): Strand => seriesOf(bookOf(pl))?.strand || 'other'
  // A teacher's own book (series "Other") is its title alone: "My units", never "Other · My units".
  const labelOf = (pl: CurriculumPlacement) => { const b = bookOf(pl); return b ? shownBookName(b, seriesOf(b)) : '?' }
  /** "IR 2": what fits beside another book on one line; the full name is in its tooltip. */
  const shortOf = (pl: CurriculumPlacement) => { const b = bookOf(pl), se = seriesOf(b); if (!b) return '?'; if (isOwnSeries(se?.name)) return shownBookName(b, se); const lv = (b.level_number || '').trim(); return [se ? initials(se.name) : '', lv.length <= 7 ? lv : ''].filter(Boolean).join(' ') || bookName(b, se) }
  const mine = theYear ? p.placements.filter(x => x.english_class === cls && x.academic_year === theYear && x.is_master) : []

  const fail = (e: string | null) => { if (e) showToast(e); return !!e }
  const step = (d: number) => { const i = PLACED_ENGLISH_CLASSES.indexOf(cls as any); setCls(PLACED_ENGLISH_CLASSES[(i + d + PLACED_ENGLISH_CLASSES.length) % PLACED_ENGLISH_CLASSES.length]) }

  // The review menu: opened from a unit's bar, it sets the review weeks after that unit (or after every section of the book).
  const [rvPop, setRvPop] = useState<{ plId: string; rowId: string; label: string; now: number; x: number; y: number } | null>(null)
  // A book's menu: opened from its name, it resets the book to its suggested lengths.
  const [bookPop, setBookPop] = useState<{ plId: string; x: number; y: number } | null>(null)
  // A line whose books are all one series (Science of Reading levels): its one label opens this list of the books.
  const [linePop, setLinePop] = useState<{ ids: string[]; x: number; y: number } | null>(null)
  const anyPop = !!(rvPop || bookPop || linePop)
  useEffect(() => {
    if (!anyPop) return
    const close = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as HTMLElement)?.closest?.('[data-pop]')) { setRvPop(null); setBookPop(null); setLinePop(null) } }
    window.addEventListener('keydown', close); window.addEventListener('pointerdown', close)
    return () => { window.removeEventListener('keydown', close); window.removeEventListener('pointerdown', close) }
  }, [anyPop])
  useEffect(() => { setRvPop(null); setBookPop(null); setOpenBar(null) }, [cls, theYear])

  // ← → switch class. Never with a modifier (Alt+← is Back), while typing, in a dialog, on a book's handle or with a menu open.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null
      const what = classKey({
        key: e.key, alt: e.altKey, ctrl: e.ctrlKey, meta: e.metaKey, shift: e.shiftKey, defaultPrevented: e.defaultPrevented,
        inField: !!el && (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) || el.isContentEditable),
        onGrip: !!el?.dataset.grip, dialogOpen: !!document.querySelector('dialog[open], [role="dialog"], [aria-modal="true"]'),
        panelOpen: anyPop, present: false,
      })
      if (what !== 'next' && what !== 'prev') return
      e.preventDefault()
      step(what === 'next' ? 1 : -1)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  // ─── Dragging ───
  const [drag, setDrag] = useState<Drag | null>(null)
  const [tip, setTip] = useState<{ x: number; y: number; pl: string } | null>(null)
  const [saving, setSaving] = useState(false)
  // The year's lane width, to choose bar labels that fit (a label that does not fit takes its shorter form).
  const tableRef = useRef<HTMLElement | null>(null)
  const [trackW, setTrackW] = useState(900)
  useEffect(() => {
    const el = tableRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const measure = () => { const t = el.querySelector('[data-track]') as HTMLElement | null; if (t) setTrackW(t.getBoundingClientRect().width) }
    const ro = new ResizeObserver(measure); ro.observe(el); measure()
    return () => ro.disconnect()
  })
  const fontPx = 11 * (typeof document !== 'undefined' ? (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ts')) || 1) : 1)
  /** Undo after a saving change: the toast puts the rows it changed (`patched`) back as they were before it (one level); other rows keep what they have then. */
  const snapOf = (plId: string, patched: string[]) => ({ rows: masterRows(p.pacing, plId).map(r => ({ ...r })), placementIds: [plId], patched })
  const undoToast = (snap: ReturnType<typeof snapOf>, message: string, label: string) => offerPacingUndo({ message, snap, label, ko, showToast, reload: p.reloadPlans, busy: setSaving })
  /** The toasts' words, the same as the unit panel's: "Into Reading 2: plan saved", "Into Reading 2: review weeks saved". */
  const savedMsg = (name: string) => ko ? `${name}: 계획을 저장했습니다` : `${name}: plan saved`
  const reviewMsg = (name: string) => ko ? `${name}: 복습 주를 저장했습니다` : `${name}: review weeks saved`
  const setReview = async (patches: { id: string; review_weeks: number }[], what: string, pl?: CurriculumPlacement) => {
    setRvPop(null); setSaving(true)
    const snap = pl ? snapOf(pl.id, patches.map(x => x.id)) : null
    if (!fail(await setReviewWeeks(patches, what))) { p.patchPacing(patches.map(x => ({ id: x.id, review_weeks: Math.max(0, Math.round(x.review_weeks * 2) / 2) }))); void p.reloadPlans(); if (snap && pl) undoToast(snap, reviewMsg(labelOf(pl)), `review weeks in ${what}`) }
    setSaving(false)
  }
  // A book's rows in plan order, read once per render (every line's drawing asks for them several times).
  const rowsCache = new Map<string, ReturnType<typeof masterRows>>()
  const rowsOf = (plId: string) => { let r = rowsCache.get(plId); if (!r) { r = masterRows(p.pacing, plId).sort((a, b) => a.sort_order - b.sort_order); rowsCache.set(plId, r) } return r }
  const suggestedWeeks = (plId: string) => rowsOf(plId).map(r => p.units.find(u => u.id === r.unit_id)?.default_weeks || 2)
  const suggestedOf = (plId: string) => sumOf(suggestedWeeks(plId))

  /** Where a book's term starts, in year teaching weeks: where it starts unless a book before it on the line runs on, and for its term's end and its aim date. */
  const termBase = (pl: CurriculumPlacement) => viewShift(pl.term, 'year', yw, hol[pl.grade].hc)

  // ─── Follow-on: books on one subject line run one after another ───
  /** Books on one line after their term: by the ladder (Science of Reading 2, 3, 4…), then when placed. */
  const orderKey = (pl: CurriculumPlacement) => lineOrderKey(placementRank(pl, p.books, p.series), pl.created_at)
  const lineOf = (grade: number, strand: Strand) => mine.filter(x => x.grade === grade && strandOf(x) === strand)
  /** Where each book on a line starts, in year teaching weeks. */
  const startsOn = (grade: number, strand: Strand) => new Map(Array.from(drawnOn(grade, strand), ([id, d]) => [id, d.start] as const))
  /** A book's drawn length with its review weeks. */
  const spanOf = (pl: CurriculumPlacement) => { const d = drawnOf(pl); return sumOf(d.weeks) + sumOf(d.reviews) }

  const save = async (pl: CurriculumPlacement, next: number[], what: string) => {
    const patches = changedWeeks(rowsOf(pl.id), next)
    if (!patches.length) { if (draftRef.current?.id === pl.id) setDraft(null); return }
    setSaving(true)
    const snap = snapOf(pl.id, patches.map(x => x.id)), label = `${labelOf(pl)} · ${pl.english_class} G${pl.grade} ${what}`
    const err = await patchMasterRows(patches, label)
    // Shown at once; the plans are read again in the background, so the next drag never waits on a reload.
    if (!fail(err)) { p.patchPacing(patches.map(x => ({ id: x.id, weeks: Math.max(0.5, Math.round(x.weeks * 2) / 2) }))); undoToast(snap, savedMsg(labelOf(pl)), label) }
    if (draftRef.current?.id === pl.id) setDraft(null)
    setSaving(false)
    void p.reloadPlans()
  }
  /** What a drag saves: the drawn lengths from where the class is onward; units before it keep their stored lengths (their drawn lengths come from the anchor, and no drag changes them). */
  const toSave = (pl: CurriculumPlacement, drawn: number[]) => { const an = anchorOf(pl), rs = rowsOf(pl.id); return drawn.map((x, i) => an && i < an.index && rs[i] ? Number(rs[i].weeks) : x) }
  /** Where a book's term ends, in year teaching weeks (Infinity when its term has no weeks). */
  const termEndOf = (pl: CurriculumPlacement) => { const h = hol[pl.grade]; const length = h ? placementLength(pl.term, yw, h.hc) : 0; return length > 0 ? termBase(pl) + length : Infinity }
  /** The term end is a hard stop: the column nothing of a book is drawn past. */
  const stopColOf = (pl: CurriculumPlacement) => { const h = hol[pl.grade], t = termEndOf(pl); return h && t < Infinity ? Math.min(N, edgeR(t, h)) : N }
  /** The term end is a hard stop: how many weeks this book can still grow before it, or a book after it on its line, would run past its own term's end
   *  (a gap before a later book takes up growth first; books cut by where the class is are skipped). */
  const stopFor = (pl: CurriculumPlacement): { room: number; by: string } => {
    if (!hol[pl.grade]) return { room: Infinity, by: pl.id }
    const line = Array.from(drawnOn(pl.grade, strandOf(pl)))
    const i = line.findIndex(([id]) => id === pl.id)
    if (i < 0) return { room: Infinity, by: pl.id }
    const st = lineStop(line.map(([id, d]) => {
      const b = p.placements.find(x => x.id === id)
      return { start: d.start, end: d.start + sumOf(d.weeks) + sumOf(d.reviews), termEnd: b ? termEndOf(b) : Infinity, cut: d.cut }
    }), i)
    return { room: st.room, by: line[st.by]?.[0] ?? pl.id }
  }
  const roomFor = (pl: CurriculumPlacement) => stopFor(pl).room
  /** "Stopped at the end of Spring (Jul 10)": the term end a book (or the one after it on its line, `by`) is held at. */
  const stoppedText = (byId: string) => {
    const b = p.placements.find(x => x.id === byId), h = b ? hol[b.grade] : undefined
    if (!b || !h) return ''
    const t = termEndOf(b), when = t < Infinity ? ` (${whenEnds(t, h)})` : ''
    return ko ? `${b.term === 'spring' ? '봄 학기' : b.term === 'fall' ? '가을 학기' : '한 해'} 끝에서 멈춤${when}` : `Stopped at the end of ${b.term === 'spring' ? 'Spring' : b.term === 'fall' ? 'Fall' : 'the year'}${when}`
  }
  /** How a bar's units take a change: an Into Reading module's stories in half weeks; a section (several units) in whole weeks, squeezed down to half weeks; a unit in whole weeks. */
  const grainOfSeg = (sg: Seg | undefined, anth: boolean): Grain => anth ? 0.5 : sg && sg.to > sg.from ? { step: 1, min: 0.5 } : 1
  /** The semester break (where Fall's teaching starts), in year teaching weeks: a year book's edges snap to it. */
  const breakOf = (pl: CurriculumPlacement) => hol[pl.grade] ? viewShift('fall', 'year', yw, hol[pl.grade].hc) : Infinity
  /** Starts a drag on a book's end, a line between bars or a bar, measured against the book's own lane. */
  const startDrag = (e: React.PointerEvent, d: Omit<Drag, 'x0' | 'width' | 'wc' | 'room' | 'stopBy' | 'over' | 'targets'>) => {
    // Always: a grab (even while the last change is saving) never starts selecting the text on the page.
    e.preventDefault()
    if (!canEdit || saving) return
    const track = (e.currentTarget as HTMLElement).closest('[data-track]') as HTMLElement | null
    if (!track) return
    const r = track.getBoundingClientRect()
    const pl = p.placements.find(x => x.id === d.plId)
    const dr = pl ? drawnOf(pl) : null
    const over = pl && dr ? Math.max(0, dr.start + sumOf(dr.weeks) + sumOf(dr.reviews) - termEndOf(pl)) : 0
    const st = pl ? stopFor(pl) : { room: Infinity, by: d.plId }
    // Snap targets: a year book's edges to the semester break; the book's end (its end grip, or its last bar slid) to the term-end stop.
    const targets: number[] = []
    if (pl?.term === 'year') targets.push(breakOf(pl))
    if (dr && (d.kind === 'end' || (d.kind === 'move' && !d.next)) && Number.isFinite(st.room)) targets.push(dr.start + sumOf(dr.weeks) + sumOf(dr.reviews) + st.room)
    // The end grip is drawn where the book is cut at its term end, so its edge is measured from there.
    const edges = d.kind === 'end' ? d.edges.map(x => x - over) : d.edges
    setDrag({ ...d, edges, x0: e.clientX, width: r.width, wc: WC, room: st.room, stopBy: st.by, over, targets })
    setHeld(false); setFloorHit(false)
    if (d.kind !== 'move') setTip({ x: e.clientX, y: e.clientY, pl: d.plId })
  }
  // A unit bar is dragged to slide it and clicked to open its review menu; the click that ends a slide opens nothing.
  const slid = useRef(false)
  // The drag is held against the term-end stop: the readout says where it stopped.
  const [held, setHeld] = useState(false)
  // The end grip is held because the last bar is at its floor: the readout says so.
  const [floorHit, setFloorHit] = useState(false)
  // ←/→ on a book's end held at the term-end stop: the same sentence, by the grip and read out (polite), so the Undo toast stays.
  const [keyStop, setKeyStop] = useState<{ x: number; y: number; text: string } | null>(null)
  const keyStopTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const showKeyStop = (el: HTMLElement, text: string) => {
    const r = el.getBoundingClientRect()
    setKeyStop({ x: r.right, y: r.top, text })
    if (keyStopTimer.current) clearTimeout(keyStopTimer.current)
    keyStopTimer.current = setTimeout(() => setKeyStop(null), 4000)
  }
  const hideKeyStop = () => { if (keyStopTimer.current) clearTimeout(keyStopTimer.current); setKeyStop(null) }
  useEffect(() => () => { if (keyStopTimer.current) clearTimeout(keyStopTimer.current) }, [])

  useEffect(() => {
    if (!drag) return
    const pl = p.placements.find(x => x.id === drag.plId)
    const h = hol[drag.grade]
    const move = (e: PointerEvent) => {
      if (!h) return
      // Pointer x back to year columns through the zoom's window.
      const colW = drag.width / Math.max(1, drag.wc)
      if (drag.kind === 'move' && Math.abs(e.clientX - drag.x0) < 4 && !draftRef.current) return
      // Teaching weeks the pointer has moved since the drag started: relative, so grabbing a handle (even one past the year) changes nothing until it moves.
      const dt = teachingAtColumnOpen(drag.col0 + (e.clientX - drag.x0) / colW, h.cols, N) - teachingAtColumnOpen(drag.col0, h.cols, N)
      // Whole weeks (under half a week of movement is no change), unless an edge comes within ¾ of a week of the semester break or the term-end stop: then exactly onto it.
      // A grab that has hardly moved (a click, a jitter) changes nothing, even beside the break.
      const delta = Math.abs(dt) < 0.25 ? 0 : snapDelta(drag.edges, dt, drag.targets)
      const cap = Math.max(0, drag.room)
      let next: number[], stopped = false, floor = false
      if (drag.kind === 'end') {
        // Only the last bar changes length (from where the class is); review weeks keep theirs. A book already past its term shrinks from where it is drawn to stop.
        // The end of the term is a hard stop: it grows only as far as fits.
        let change = delta < 0 ? delta - drag.over : delta
        if (change > cap + 1e-9) { stopped = true; change = cap }
        // A book past its term: the bar the cut falls in, with the hidden units after it giving their slack first.
        const r = pullEnd(drag.w0, drag.bar, drag.tail ?? null, change, drag.gBar, drag.gTail ?? drag.gBar, drag.k)
        next = r.weeks
        floor = Math.abs(r.done - change) > 1e-6
      } else if (drag.kind === 'div') {
        // The line between two bars trades time between them only: the bar after it, the bars after that and the book's end stay put.
        next = drag.next ? tradeBars(drag.w0, drag.bar, drag.next, delta, drag.gBar, drag.gNext) : drag.w0.slice()
      } else {
        // A bar slides keeping its length: the bar before fills the gap and the bar after gives the time back, so the bars after stay put.
        // The last bar moves the book's end, up to the term-end stop.
        let dd = delta
        if (!drag.next && dd > cap + 1e-9) { stopped = true; dd = cap }
        next = slideBar(drag.w0, drag.prev, drag.bar, drag.next, dd, drag.gPrev, drag.gNext)
      }
      setHeld(stopped); setFloorHit(floor)
      setDraft({ id: drag.plId, weeks: next })
      setTip({ x: e.clientX, y: e.clientY, pl: drag.plId })
    }
    const up = () => {
      setDrag(null); setTip(null); setHeld(false); setFloorHit(false)
      const d = draftRef.current
      if (drag.kind === 'move' && d && d.id === drag.plId) { slid.current = true; setTimeout(() => { slid.current = false }, 0) }
      if (!pl || !d || d.id !== pl.id) return
      // Nothing moved (or less than a week): nothing saved, so no half-week length is rewritten by a click.
      if (d.weeks.length === drag.w0.length && d.weeks.every((x, i) => Math.abs(x - drag.w0[i]) < 1e-9)) { setDraft(null); return }
      void save(pl, toSave(pl, d.weeks), drag.kind === 'end' ? 'stretched on the class plan' : drag.kind === 'move' ? (drag.anth ? 'a module moved on the class plan' : drag.group ? 'a section moved on the class plan' : 'a unit moved on the class plan') : (drag.anth ? 'a module traded with the next on the class plan' : drag.group ? 'a section traded with the next on the class plan' : 'a unit traded with the next on the class plan'))
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    document.body.style.userSelect = 'none'
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); document.body.style.userSelect = '' }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag])

  if (p.loading) return <Loading rows={5} />
  if (p.missing) return <p className="text-[length:calc(12.5px*var(--ts))] text-warn">{p.missing === 'catalogue' ? needsUpdate({ en: 'curriculum catalog', ko: '교재 목록' }, ko) : needsUpdate({ en: 'curriculum placements', ko: '교재 배치' }, ko)}</p>

  const TERM_TAG: Record<Term, string> = { spring: ko ? '봄' : 'Spring', fall: ko ? '가을' : 'Fall', year: ko ? '한 해' : 'Year' }
  const ZOOM_LABEL: Record<Zoom, string> = { year: ko ? '한 해' : 'Year', spring: ko ? '봄' : 'Spring', fall: ko ? '가을' : 'Fall' }
  /** A year column as a position in the zoom's window. */
  const pos = (col: number) => `${((col - c0) / WC) * 100}%`
  const colWidth = `${100 / WC}%`
  /** Whether a year column (an edge) is inside the zoom's window. */
  const inWin = (col: number) => col >= c0 - 1e-9 && col <= c1 + 1e-9
  /** Right and left edges, in columns, of a span of teaching weeks: holiday columns skipped, fractions kept, past the last week counted on. */
  const edgeR = (t: number, h: Hol) => t <= 0 ? 0 : columnOfTeaching(t, h.cols, N) - (Math.ceil(t - 1e-9) - t)
  const edgeL = (t: number, h: Hol) => { const k = Math.floor(t + 1e-9) + 1; return columnOfTeaching(k, h.cols, N) - 1 + (t - (k - 1)) }
  const lastTeaching = (h: Hol) => teachingAtColumn(N, h.cols, N)
  const whenEnds = (t: number, h: Hol) => {
    const c = Math.ceil(edgeR(t, h) - 1e-9)
    if (c >= 1 && c <= N) return fmtDay(weeks[c - 1].friday) + ((c <= springCols ? assumed.spring : assumed.fall) ? '*' : '')
    return ko ? `한 해 끝 + ${num(t - lastTeaching(h))}주` : `${num(t - lastTeaching(h))} wk after the year`
  }
  const todayPos = todayPosition(weeks, today)
  /** Whether a book is drawn one bar per section: in Year view, a book (not an anthology) whose units fall into sections (Science of Reading). */
  /** A Science of Reading level book (Level 1 Alphabet … Level 9): its level number, else null. In Year view it is one bar named by its level. */
  const sorLevel = (pl: CurriculumPlacement) => {
    const b = bookOf(pl), se = seriesOf(b)
    return se && /^science of reading$/i.test(se.name.trim()) && (b?.level_number || '').trim() ? b!.level_number.trim() : null
  }
  const bySection = (pl: CurriculumPlacement) => {
    if (zoom !== 'year' || seriesOf(bookOf(pl))?.kind === 'anthology') return false
    if (sorLevel(pl) && rowsOf(pl.id).length > 0) return true
    return hasSections(rowsOf(pl.id).map(r => { const u = p.units.find(x => x.id === r.unit_id); return u ? sectionKey(u.title) : 'other' }))
  }
  /** A book's bars: one per unit (phonics by pattern), one per module for an anthology, or in Year view one per section for a sectioned book. */
  const segsOf = (pl: CurriculumPlacement): Seg[] => {
    const se = seriesOf(bookOf(pl)), phonics = se?.strand === 'phonics'
    const rows = rowsOf(pl.id)
    const units = rows.map(r => p.units.find(u => u.id === r.unit_id))
    const level = zoom === 'year' ? sorLevel(pl) : null
    if (level && rows.length) {
      // Display only: in Year view a Science of Reading level is one bar, "Level 3"; hover lists its patterns in order.
      const b = bookOf(pl)
      const name = ko ? `${level}단계` : `Level ${level}`
      const patterns = units.map(u => u ? sp(unitLabels(u.title, phonics)[0]) : '').filter(Boolean)
      const full = b?.title ? `${name} · ${sp(b.title)}` : name
      return [{ key: 'L' + rows[0].id, labels: [full, name, ko ? `${level}단계` : `L${level}`], kind: 'sec' as const, alt: false, title: `${full}\n${patterns.join(' · ')}`, from: 0, to: rows.length - 1 }]
    }
    if (bySection(pl)) {
      // Display only: a section is one bar, named flat; its patterns are in the tooltip. A unit outside a section keeps its own bar.
      let alt = false
      return sectionRuns(units.map(u => u ? sectionKey(u.title) : 'other')).map(run => {
        const u0 = units[run.from]
        if (run.key === null || run.to === run.from) {
          const labels = u0 ? unitLabels(u0.title, phonics).map(t => sp(t)) : [`#${run.from + 1}`]
          const kind = /^Unit \d+$/.test(labels[0]) ? 'unit' as const : /^School Link \d+$/.test(labels[0]) ? 'sl' as const : 'free' as const
          if (run.key !== null) alt = !alt
          return { key: rows[run.from].id, labels, kind, alt: kind === 'sl' || (run.key !== null && alt), title: u0 ? sp(u0.title) : '', from: run.from, to: run.to }
        }
        alt = !alt
        const name = sp(u0 ? splitUnitTitle(u0.title).badge : run.key)
        const patterns = units.slice(run.from, run.to + 1).map(u => u ? sp(unitLabels(u.title, phonics)[0]) : '').filter(Boolean)
        return { key: 's' + rows[run.from].id, labels: [name], kind: 'sec' as const, alt, title: `${name} · ${patterns.join(', ')}`, from: run.from, to: run.to }
      })
    }
    if (se?.kind === 'anthology') return moduleGroups(units.map(u => ({ title: u?.title || '', summary: u?.summary || '' }))).map((g, i) => ({ key: g.key, labels: g.label === g.key ? [g.key] : [g.label, g.key], kind: 'mod' as const, alt: i % 2 === 1, title: `${g.label} · ${g.to - g.from + 1} ${g.to === g.from ? 'story' : 'stories'}`, from: g.from, to: g.to }))
    // Every other section (Closed Syllables, Silent e…) in the deeper fill, so a section reads as one block.
    let alt = false, prev = ''
    return units.map((u, i) => {
      const key = u ? sectionKey(u.title) : 'other'
      if (i > 0 && key !== 'other' && key !== prev) alt = !alt
      prev = key
      const labels = u ? unitLabels(u.title, phonics).map(t => sp(t)) : [`#${i + 1}`]
      const kind = /^Unit \d+$/.test(labels[0]) ? 'unit' as const : /^School Link \d+$/.test(labels[0]) ? 'sl' as const : 'free' as const
      return { key: rows[i].id, labels, kind, alt: kind === 'sl' || (key !== 'other' && alt), title: u ? sp(u.title) : '', from: i, to: i }
    })
  }
  /** The unit (or module) a book is on at a level test, for its tag; none at or past the book's term end (`stop`, where its drawing stops). */
  const tagAt = (segs: Seg[], w: number[], shift: number, h: Hol, col: number, stop: number): string | null => {
    if (!w.length || col >= stop - 1e-9) return null
    const at = unitAt(w, teachingAtColumn(col, h.cols, N) - shift)
    if (at === null) return null
    if (at === 'done') return '✓'
    const sg = segs.find(s => at >= s.from && at <= s.to)
    return sg ? (/^M\d+$/.test(sg.key) ? sg.key : sg.labels[sg.labels.length - 1]) : null
  }
  /** A book's aim date: its column for the flag, and how far after it the book ends (0 when it ends in time, or when the date is outside the book's term). */
  const aimOf = (pl: CurriculumPlacement, shift: number, total: number) => {
    if (!pl.aim_date) return null
    const w = aimWeek(pl.aim_date, pl.term, yw, hol[pl.grade].sets)
    const after = w === null ? 0 : shift + total - (termBase(pl) + w)
    return { col: todayPosition(weeks, pl.aim_date), after: after > 0.01 ? after : 0 }
  }

  /** A phonics book with many short units (Science of Reading: 91) gets a tall row, its patterns written up the bars so each one can be read; not in Year view when it is drawn by section. */
  const tall = (r: Row) => r.strand === 'phonics' && lineOf(r.grade, r.strand).some(pl => rowsOf(pl.id).length > 16 && !bySection(pl))
  /** A line's books in the order they run. */
  /** A line of only the teacher's own books (strand other): its heading is "My units", not "Other". */
  const ownLine = (r: Row) => r.strand === 'other' && plsOf(r).every(pl => isOwnSeries(seriesOf(bookOf(pl))?.name))
  const plsOf = (r: Row) => { const st = startsOn(r.grade, r.strand); return lineOf(r.grade, r.strand).sort((a, b) => (st.get(a.id) ?? 0) - (st.get(b.id) ?? 0) || orderKey(a).localeCompare(orderKey(b))) }
  const hasAim = (r: Row) => lineOf(r.grade, r.strand).some(pl => !!pl.aim_date)

  // ─── Rows: each grade's subjects that have a book this year ───
  const rows: Row[] = []
  for (const g of GRADES) for (const s of STRANDS) if (mine.some(x => x.grade === g && strandOf(x) === s)) rows.push({ key: `${g}|${s}`, grade: g, strand: s })

  /** The year's backdrop in a lane: assumed halves shaded, holiday weeks hatched, the half line, level tests and today. Inside the window's clip. */
  const backdrop = (g: number) => {
    const h = hol[g]
    return <>
      {assumed.spring && <div className="absolute top-0 bottom-0 bg-paper-2/70" style={{ left: pos(0), width: `${(springCols / WC) * 100}%` }} />}
      {assumed.fall && <div className="absolute top-0 bottom-0 bg-paper-2/70" style={{ left: pos(springCols), width: `${((N - springCols) / WC) * 100}%` }} />}
      {Array.from(h.cols).map(c => <div key={'h' + c} title={h.names.get(c)} className="absolute top-0 bottom-0" style={{ left: pos(c - 1), width: colWidth, backgroundImage: 'repeating-linear-gradient(135deg, rgb(var(--paper-3)) 0 5px, transparent 5px 9px)' }} />)}
      <div className="absolute top-0 bottom-0 border-l-2 border-ink/25" style={{ left: pos(springCols) }} />
      {pins.map(pn => <div key={pn.label} className="absolute top-0 bottom-0 border-l border-dashed border-ink/45 pointer-events-none" style={{ left: pos(pn.col) }} />)}
      {todayPos !== null && <div title={ko ? '오늘' : 'Today'} className="absolute top-0 bottom-0 border-l-2 border-accent pointer-events-none z-[4]" style={{ left: pos(todayPos - 1) }} />}
    </>
  }

  const lane = (r: Row) => {
    const h = hol[r.grade]
    const tl = tall(r), barH = tl ? TALL_ROW - 20 : 20
    const drawn = drawnOn(r.grade, r.strand)
    const items = plsOf(r).map(pl => {
      const b = bookOf(pl), tone = bookTone(seriesOf(b)?.color)
      // As drawn: re-anchored where the class has moved (a unit cut to 0 weeks is not drawn).
      const dr = drawn.get(pl.id) ?? drawnOf(pl), an = anchorOf(pl)
      const w = dr.weeks, segs = segsOf(pl), rowsP = rowsOf(pl.id), rv = dr.reviews
      // Where each unit starts, counting the review weeks before it.
      const at: number[] = []; w.reduce((a, x, i) => { at.push(a); return a + x + (rv[i] || 0) }, 0)
      const spans = w.map((x, i) => x + (rv[i] || 0))
      const shift = dr.start
      const total = sumOf(spans), length = placementLength(pl.term, yw, h.hc)
      const termEndT = termBase(pl) + length
      const startCol = edgeL(shift, h), endCol = Math.min(N, edgeR(shift + total, h)), termEnd = Math.min(N, edgeR(termEndT, h))
      // The end of the term is a hard stop: nothing is drawn past it.
      const stopCol = length > 0 ? termEnd : N
      // Units that start at or after the term's end are not drawn; a tag at the term's edge says how many (hover names them).
      const hiddenAt = length > 0 ? w.flatMap((x, k) => x > 1e-9 && edgeL(shift + at[k], h) >= stopCol - 1e-9 ? [k] : []) : []
      const hidden = hiddenAt.length
      const hiddenNames = hiddenAt.map(k => { const u = p.units.find(uu => uu.id === rowsP[k]?.unit_id); return u ? sp(unitLabels(u.title, seriesOf(b)?.strand === 'phonics')[0]) : `#${k + 1}` })
      const sug2 = suggestedOf(pl.id) + sumOf(rowsP.map(reviewOf)), sugEnd = Math.min(N, edgeR(shift + sug2, h))
      const anthology = seriesOf(b)?.kind === 'anthology'
      const aim = aimOf(pl, shift, total)
      // The suggested-length outline compares the lengths teachers set (or the draft), never the drift.
      const planned = draft && draft.id === pl.id ? total : totalWeeks(rowsP)
      // Units before `lo` are where the class has been: no drag moves them, so the anchor's start stays put.
      const lo = an ? an.index : 0
      // A book cut where the next one on its line starts (the class has moved on) is drawn from that, so it is not dragged.
      const drags = canEdit && !dr.cut
      return { pl, b, tone, w, segs, rowsP, rv, at, spans, shift, total, startCol, endCol: Math.min(endCol, stopCol), stopCol, hidden, hiddenAt, hiddenNames, sug2, sugEnd, anthology, aim, planned, lo, drags }
    })
    // Labels: the longest form that fits each bar; numbered bars of one kind all take the same form.
    const room = (L: number, R: number) => tl ? barH - 14 : (R - L) / WC * trackW - 10
    const barCls = `absolute top-[15px] rounded-[4px] text-[length:calc(11px*var(--ts))] font-semibold overflow-hidden whitespace-nowrap text-left ${tl ? 'py-1.5 leading-none [writing-mode:vertical-rl] rotate-180 flex items-center' : 'px-1 leading-[20px]'}`
    return (
      <div data-track className="absolute inset-0 select-none" style={{ marginRight: TRACK_PAD }}>
        {/* The zoom's window: everything drawn in columns is clipped to it. */}
        <div className="absolute inset-0 overflow-hidden">
          {backdrop(r.grade)}
          {items.map(it => {
            const { pl, tone, w, segs, rowsP, rv, at, shift, anthology, lo, drags } = it
            const span = (sg: Seg) => { const a = shift + at[sg.from], z = shift + at[sg.to] + w[sg.to]; return { a, z, L: edgeL(a, h), R: Math.min(N, edgeR(z, h), it.stopCol) } }
            // A unit (or module) cut to nothing by where the class is: not drawn.
            const shown = (sg: Seg) => sumOf(w.slice(sg.from, sg.to + 1)) > 1e-9
            const level: Record<string, number> = {}
            for (const kind of ['unit', 'sl'] as const) {
              const ks = segs.filter(sg => sg.kind === kind && shown(sg)).map(sg => ({ sg, ...span(sg) })).filter(x => x.L < c1 && x.R > c0)
              if (ks.length) level[kind] = levelForAll(ks.map(x => x.sg.labels), ks.map(x => room(x.L, x.R)), t => textWidth(t, fontPx))
            }
            const labelOfSeg = (sg: Seg, L: number, R: number) => { const ls = sg.labels; if (sg.kind === 'unit' || sg.kind === 'sl') return ls[Math.min(ls.length - 1, level[sg.kind] ?? 0)]; const t = pickLabel(ls, room(L, R), x => textWidth(x, fontPx)); return textWidth(t, fontPx) <= room(L, R) + 4 ? t : '' }
            // Review blocks open this menu (with Take off); a unit's bar opens its details.
            const reviewMenu = (e: React.MouseEvent, k: number, name: string) => { if (!canEdit) return; const rc = (e.currentTarget as HTMLElement).getBoundingClientRect(); setBookPop(null); setRvPop({ plId: pl.id, rowId: rowsP[k].id, label: name, now: reviewOf(rowsP[k]), x: rc.left + rc.width / 2, y: rc.bottom + 6 }) }
            return (
              <Fragment key={pl.id}>
                {/* The suggested length: only while this book is dragged. */}
                {drag?.plId === pl.id && Math.abs(it.planned - it.sug2) > 0.01 && <div title={ko ? `제안 길이 ${num(it.sug2)}주` : `Suggested length: ${num(it.sug2)} wk`} className="absolute top-[12px] rounded border-[1.5px] border-dashed pointer-events-none" style={{ left: pos(it.startCol), width: `${(Math.max(0.5, Math.min(it.sugEnd, it.stopCol) - it.startCol) / WC) * 100}%`, height: barH + 6, borderColor: tone.edge }} />}
                {segs.map((sg, si) => {
                  if (!shown(sg)) return null
                  const { a, z, L, R } = span(sg)
                  if (L >= c1 || R <= c0 || L >= it.stopCol - 1e-9) return null
                  // Any bar but the first slides: it keeps its length, the bar before it fills the gap and the bar after gives the time back, so the bars after stay put.
                  // Not where the class is (its start is fixed by it) nor before it.
                  const slides = drags && sg.from > lo
                  const pv = segs[si - 1], nx = segs[si + 1]
                  return (
                    <button key={sg.key + sg.from} aria-expanded={openBar?.plId === pl.id && openBar.ids[0] === rowsP[sg.from].id} title={`${sg.title} · ${num(z - a)} wk · ${ko ? '끝' : 'ends'} ${whenEnds(z, h)}${ko ? ' · 눌러서 자세히 보기' + (slides ? ', 끌어서 옮기기' : '') : ' · click for details' + (slides ? ', drag to move it' : '')}`}
                      onClick={() => { if (slid.current) return; setRvPop(null); setBookPop(null); setOpenBar(o => o && o.plId === pl.id && o.ids[0] === rowsP[sg.from].id && o.ids.length === sg.to - sg.from + 1 ? null : { plId: pl.id, ids: rowsP.slice(sg.from, sg.to + 1).map(x => x.id), grade: r.grade }) }}
                      onPointerDown={slides ? (e: React.PointerEvent) => { if (e.button === 0) startDrag(e, { plId: pl.id, kind: 'move', k: sg.from, to: sg.to, w0: w.slice(), grade: r.grade, col0: L, anth: anthology, group: anthology || sg.kind === 'sec',
                        bar: [sg.from, sg.to], prev: pv ? [Math.max(pv.from, lo), pv.to] : null, next: nx ? [nx.from, nx.to] : null,
                        gBar: grainOfSeg(sg, anthology), gPrev: grainOfSeg(pv, anthology), gNext: grainOfSeg(nx, anthology),
                        edges: [shift + at[sg.from], shift + at[sg.to] + w[sg.to], shift + at[sg.to] + w[sg.to] + (rv[sg.to] || 0)] }) } : undefined}
                      className={`${barCls} ${slides ? 'cursor-grab active:cursor-grabbing touch-none' : 'cursor-pointer'} hover:brightness-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent`}
                      style={{ left: `calc(${pos(L)} + 1px)`, width: `calc(${(Math.max(0.2, R - L) / WC) * 100}% - 2px)`, height: barH, background: sg.alt ? tone.alt : tone.fill, color: tone.text, boxShadow: `inset 0 0 0 1px ${tone.edge}` }}>
                      {labelOfSeg(sg, L, R)}
                    </button>
                  )
                })}
                {rv.map((x, k) => {
                  if (!x || !w[k]) return null
                  const a = shift + at[k] + w[k], L = edgeL(a, h), R = Math.min(N, edgeR(a + x, h), it.stopCol)
                  if (L >= c1 || R <= c0 || L >= it.stopCol - 1e-9) return null
                  const u = p.units.find(uu => uu.id === rowsP[k].unit_id), name = u ? unitLabels(u.title, seriesOf(it.b)?.strand === 'phonics')[0] : ''
                  const lab = pickLabel([ko ? '복습' : 'Review', 'R'], room(L, R), t => textWidth(t, fontPx))
                  return (
                    <button key={'rv' + k} disabled={!canEdit} onClick={e => reviewMenu(e, k, name)} title={`${ko ? '복습' : 'Review'}: ${name} · ${num(x)} wk${canEdit ? (ko ? ' · 눌러서 바꾸거나 빼기 (Delete 키)' : ' · click to change it or take it off (or press Delete)') : ''}`}
                      onKeyDown={e => { if ((e.key === 'Delete' || e.key === 'Backspace') && canEdit && !saving) { e.preventDefault(); void setReview([{ id: rowsP[k].id, review_weeks: 0 }], `${labelOf(pl)} · ${pl.english_class} G${pl.grade}`, pl) } }}
                      className={`${barCls} ${canEdit ? 'cursor-pointer' : 'cursor-default'}`}
                      style={{ left: `calc(${pos(L)} + 1px)`, width: `calc(${(Math.max(0.2, R - L) / WC) * 100}% - 2px)`, height: barH, color: tone.text, boxShadow: `inset 0 0 0 1px ${tone.edge}`, backgroundImage: `repeating-linear-gradient(135deg, ${tone.alt} 0 5px, ${tone.fill} 5px 10px)` }}>
                      {textWidth(lab, fontPx) <= room(L, R) + 4 ? lab : ''}
                    </button>
                  )
                })}
                {it.aim && it.aim.col !== null && <div title={`${ko ? '목표' : 'Aim'}: ${fmtDay(pl.aim_date!)}${it.aim.after ? (ko ? ` · ${num(it.aim.after)}주 뒤에 끝남` : ` · ends ${num(it.aim.after)} wk after it`) : ''}`} className="absolute top-1 bottom-1 w-0 border-l-2 border-dashed border-ink-2 z-[2]" style={{ left: pos(it.aim.col - 1) }} />}
              </Fragment>
            )
          })}
        </div>
        {/* Outside the clip: level-test tags and the handles, each only when its column is in the window. */}
        {items.map(it => {
          const { pl, tone, w, segs, rowsP, rv, at, spans, shift, total, endCol, anthology, lo, drags } = it
          // The end grip changes only the book's last bar that shows, from where the class is: for a book past its term, the bar the cut falls in,
          // with the units after it (hidden past the term end) as its tail.
          const hiddenSet = new Set(it.hiddenAt)
          let lastVis = -1
          for (let k = w.length - 1; k >= 0; k--) if (w[k] > 1e-9 && !hiddenSet.has(k)) { lastVis = k; break }
          const lastSeg = (lastVis >= 0 ? segs.find(sg => lastVis >= sg.from && lastVis <= sg.to) : undefined) ?? segs[segs.length - 1] ?? { from: 0, to: Math.max(0, w.length - 1), labels: [] as string[] } as Seg
          const lastBar: [number, number] = [Math.max(lastSeg.from, lo), lastSeg.to]
          const lastGrain = grainOfSeg(lastSeg, anthology)
          const tail: [number, number] | null = lastSeg.to < w.length - 1 ? [lastSeg.to + 1, w.length - 1] : null
          const tailSegs = tail ? segs.filter(sg => sg.to >= tail[0]) : []
          const tailGrain: Grain = anthology ? 0.5 : { step: 1, min: tailSegs.some(sg => sg.to > sg.from) ? 0.5 : 1 }
          const lastName = lastSeg.labels?.[lastSeg.labels.length - 1] ?? `#${lastSeg.to + 1}`
          const lenOfLast = (ws: number[]) => sumOf(ws.slice(lastSeg.from, lastSeg.to + 1))
          return (
            <Fragment key={pl.id}>
              {/* Units that start at or after the term end (the hard stop): a tag on the book's end, at the term's edge; hover lists them. */}
              {it.hidden > 0 && inWin(it.stopCol) && (
                <span tabIndex={0} title={`${ko ? '학기 끝 전에 들어가지 않는 단원' : 'Units that don’t fit before the term ends'}: ${it.hiddenNames.join(' · ')}`}
                  aria-label={`${ko ? `${labelOf(pl)}: 학기 끝 전에 들어가지 않는 단원 ${it.hidden}개` : `${labelOf(pl)}: ${it.hidden} ${it.hidden === 1 ? 'unit doesn’t' : 'units don’t'} fit before the term ends`}: ${it.hiddenNames.join(', ')}`}
                  className="absolute top-0 -translate-x-full -ml-2 z-[4] rounded-sm bg-warn-soft text-warn border border-warn/40 px-1 text-[length:calc(11px*var(--ts))] font-semibold leading-[12px] whitespace-nowrap cursor-help" style={{ left: pos(it.stopCol) }}>
                  {ko ? `+${it.hidden}개 단원 안 들어감` : `+${it.hidden} ${it.hidden === 1 ? 'unit doesn’t' : 'units don’t'} fit`}
                </span>
              )}
              {pins.filter(pn => inWin(pn.col)).map(pn => { const tag = tagAt(segs, spans, shift, h, pn.col, it.stopCol); return tag ? <span key={pn.label} title={`${pn.label}: ${tag === '✓' ? (ko ? '끝남' : 'finished') : tag}`} className="absolute top-0 -translate-x-1/2 z-[3] rounded-sm bg-ink text-paper px-1 text-[length:calc(11px*var(--ts))] font-semibold leading-[14px] whitespace-nowrap pointer-events-none max-w-[110px] truncate" style={{ left: pos(pn.col) }}>{tag}</span> : null })}
              {drags && rowsP.length > 1 && segs.map((sg, si) => {
                // The line after each bar but the last; from where the class is on, so the lines before it (and its start) stay put.
                const k = sg.to
                if (k >= w.length - 1 || k < lo) return null
                const col = edgeR(shift + at[k] + w[k], h)
                if (col <= 0 || col >= N || col <= c0 || col >= c1 || col >= it.stopCol - 1e-9) return null
                // It trades time between this bar and the next: a module (or a section in Year view) shares it over its units (from where the class is, in its own module).
                const group = anthology || sg.kind === 'sec'
                const k0 = Math.max(sg.from, lo), nx = segs[si + 1]
                if (!nx) return null
                const nxName = nx.labels[nx.labels.length - 1]
                return <span key={'d' + k} role="separator" aria-label={anthology ? `${ko ? '모듈 끝' : 'End of'} ${sg.key}` : sg.kind === 'sec' ? `${ko ? '단원군 끝' : 'End of'} ${sg.labels[0]}` : `${ko ? '단원 끝' : 'End of unit'} ${k + 1}`} title={anthology ? (ko ? `끌어서 이 모듈 길이 조절 (${nxName}이(가) 시간을 내주거나 받음, 뒤 모듈은 그대로)` : `Drag to make this module longer or shorter; ${nxName} gives or takes the time and the modules after stay put`) : sg.kind === 'sec' ? (ko ? `끌어서 이 단원군 길이 조절 (단원끼리 고르게 나눔, ${nxName}이(가) 시간을 내주거나 받음)` : `Drag to make this section longer or shorter; its units share the change and ${nxName} gives or takes the time`) : (ko ? `끌어서 이 단원 길이 조절 (${nxName}이(가) 시간을 내주거나 받음, 뒤 단원은 그대로)` : `Drag to make this unit longer or shorter; ${nxName} gives or takes the time and the units after stay put`)}
                  onPointerDown={e => startDrag(e, { plId: pl.id, kind: 'div', k: k0, to: k, w0: w.slice(), grade: r.grade, col0: col, anth: anthology, group,
                    bar: [k0, k], prev: null, next: [nx.from, nx.to], gBar: grainOfSeg(sg, anthology), gPrev: 1, gNext: grainOfSeg(nx, anthology),
                    edges: [shift + at[k] + w[k], shift + at[k] + w[k] + (rv[k] || 0)] })}
                  className="absolute top-[13px] w-[18px] -ml-[9px] cursor-col-resize z-[3] group touch-none" style={{ left: pos(col), height: barH + 4 }}>
                  <span className="absolute left-[8px] top-1 bottom-1 w-[2px] rounded bg-ink opacity-0 group-hover:opacity-70" />
                </span>
              })}
              {drags && rowsP.length > 0 && segs.length > 0 && endCol > c0 + 1e-9 && endCol <= c1 + 1e-9 && (
                <button data-grip="1" aria-label={ko ? '책 길이 조절' : `Stretch or squeeze ${labelOf(pl)}`} title={`${ko ? '끌어서 길이 조절 (←/→ 키도 됨)' : 'Drag to stretch or squeeze (or use ← →)'}${it.hidden ? (ko ? ` · ${it.hidden}개 단원이 학기 끝 전에 들어가지 않습니다` : ` · ${it.hidden} ${it.hidden === 1 ? 'unit doesn’t' : 'units don’t'} fit before the term ends`) : ''}`}
                  onPointerDown={e => startDrag(e, { plId: pl.id, kind: 'end', k: lo, w0: w.slice(), grade: r.grade, col0: endCol, anth: anthology, group: lastSeg.to > lastSeg.from,
                    bar: lastBar, prev: null, next: null, gBar: lastGrain, gPrev: 1, gNext: 1, edges: [shift + total], tail, gTail: tailGrain })}
                  onKeyDown={e => {
                    if ((e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') || saving) return
                    e.preventDefault()
                    // The book's end to the next whole week line either way; only the last bar changes (from where the class is on).
                    // A book already past its term end steps from where it is cut, so the first ← shows.
                    const end = shift + total, past = Math.max(0, end - termEndOf(pl))
                    const now = end - (e.key === 'ArrowLeft' ? past : 0)
                    let change = (e.key === 'ArrowRight' ? Math.floor(now + 1e-9) + 1 : Math.ceil(now - 1e-9) - 1) - end
                    // The end of the term is a hard stop: a step past it goes only as far as it (none when the book is already there).
                    const st = stopFor(pl)
                    if (change > Math.max(0, st.room) + 1e-9) {
                      if (st.room <= 1e-9) { showKeyStop(e.currentTarget, stoppedText(st.by)); return }
                      change = st.room
                    }
                    const r = pullEnd(w, lastBar, tail, change, lastGrain, tailGrain, lo)
                    // The last bar at its floor: nothing to save; a part of the step taken: saved, and the bubble says where it stopped.
                    if (Math.abs(r.done) < 1e-6) { showKeyStop(e.currentTarget, ko ? `${lastName}은(는) 이미 ${num(lenOfLast(w))}주라 더 줄일 수 없습니다` : `${lastName} is already at ${num(lenOfLast(w))} wk and can’t be shorter`); return }
                    if (Math.abs(r.done - change) > 1e-6) showKeyStop(e.currentTarget, ko ? `${lastName}은(는) 이미 ${num(lenOfLast(r.weeks))}주입니다` : `${lastName} is already at ${num(lenOfLast(r.weeks))} wk`)
                    else hideKeyStop()
                    void save(pl, toSave(pl, r.weeks), 'stretched on the class plan')
                  }}
                  onBlur={hideKeyStop}
                  className="absolute top-[10px] w-[22px] -ml-[11px] cursor-ew-resize z-[5] flex items-center justify-center touch-none rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent" style={{ left: pos(endCol), height: barH + 10 }}>
                  <span className="w-[6px] rounded-sm" style={{ height: barH, background: tone.text, boxShadow: '0 0 0 2px rgb(var(--white))' }} />
                </button>
              )}
            </Fragment>
          )
        })}
      </div>
    )
  }

  /** Other classes and grades on the books of a line, each drawn where it runs in its own line (read-only, dashed). */
  const othersOf = (r: Row) => {
    if (!others) return []
    const pls = plsOf(r)
    return pls.flatMap(pl => othersOnBook(p.placements, pl).map(o => {
      const line = p.placements.filter(x => x.is_master && x.english_class === o.english_class && x.grade === o.grade && x.academic_year === o.academic_year && strandOf(x) === strandOf(o))
      const rowsO = (x: CurriculumPlacement) => masterRows(p.pacing, x.id)
      const st = followOnStarts(line.map(x => ({ id: x.id, term: x.term, created_at: orderKey(x), span: totalWeeks(rowsO(x)) })), yw, hol[o.grade].hc)
      return { pl, o, shift: st.get(o.id) ?? 0, total: totalWeeks(rowsO(o)), multi: pls.length > 1 }
    }))
  }
  const othersRows = (r: Row) => othersOf(r).map(({ pl, o, shift, total, multi }) => {
    const h = hol[o.grade], tone = bookTone(seriesOf(bookOf(o))?.color)
    // The term end is a hard stop: nothing is drawn past it.
    const stop = stopColOf(o), L = edgeL(shift, h), R = Math.min(N, edgeR(shift + total, h), stop)
    const tip = `${labelOf(o)} · ${o.english_class} G${o.grade} · ${num(total)} ${ko ? '주' : 'wk'} · ${ko ? '끝' : 'ends'} ${whenEnds(shift + total, h)}`
    return (
      <div key={pl.id + o.id} role="row" className="grid border-b border-rule/50 bg-paper/40" style={{ gridTemplateColumns: COLS, height: OTHER_H }}>
        <div role="cell" className="pl-4 pr-2 flex items-center min-w-0 text-[length:calc(11px*var(--ts))] text-ink-3 leading-none"><span className="truncate" title={tip}>↳ {o.english_class} G{o.grade}{multi ? ` · ${shortOf(pl)}` : ''}</span></div>
        <div role="cell" className="relative">
          <div data-track className="relative h-full select-none" style={{ marginRight: TRACK_PAD }}>
            <div className="absolute inset-0 overflow-hidden">
              {backdrop(o.grade)}
              {total > 0 && L < c1 && R > c0 && L < stop - 1e-9 && <div title={tip} className="absolute top-[2px] bottom-[2px] rounded-[3px] border border-dashed pointer-events-none" style={{ left: `calc(${pos(L)} + 1px)`, width: `calc(${(Math.max(0.2, R - L) / WC) * 100}% - 2px)`, borderColor: tone.text, background: tone.alt, opacity: 0.55 }} />}
            </div>
          </div>
        </div>
      </div>
    )
  })

  /** A folded grade's summary: a thin strip per book across the year, a line per subject. */
  const strips = (g: number, gRows: Row[]) => {
    const h = hol[g]
    return gRows.flatMap((r, i) => {
      const starts = startsOn(r.grade, r.strand)
      return plsOf(r).map(pl => {
        const shift = starts.get(pl.id) ?? 0, total = spanOf(pl)
        if (total <= 0) return null
        // The term end is a hard stop: nothing is drawn past it.
        const stop = stopColOf(pl), L = edgeL(shift, h), R = Math.min(N, edgeR(shift + total, h), stop)
        if (L >= c1 || R <= c0 || L >= stop - 1e-9) return null
        const tone = bookTone(seriesOf(bookOf(pl))?.color)
        return <div key={pl.id} title={labelOf(pl)} className="absolute rounded-sm" style={{ top: 7 + i * (STRIP + 2), height: STRIP, left: `calc(${pos(L)} + 1px)`, width: `calc(${(Math.max(0.2, R - L) / WC) * 100}% - 2px)`, background: tone.alt, boxShadow: `inset 0 0 0 1px ${tone.edge}` }} />
      })
    })
  }

  /** The book's units spaced evenly over the length it has now (cut at the term end if it runs past it), from where the class is on;
   *  whole weeks, an Into Reading story half weeks. Null when the book has no units to space. */
  const evenWeeks = (pl: CurriculumPlacement): number[] | null => {
    const dr = drawnOf(pl), n = dr.weeks.length
    const lo = Math.min(anchorOf(pl)?.index ?? 0, n)
    if (n - lo < 2) return null
    const over = Math.max(0, dr.start + sumOf(dr.weeks) + sumOf(dr.reviews) - termEndOf(pl))
    const step = seriesOf(bookOf(pl))?.kind === 'anthology' ? 0.5 : 1
    const total = Math.max((n - lo) * step, sumOf(dr.weeks.slice(lo)) - over)
    return [...dr.weeks.slice(0, lo), ...spreadEvenly(Math.floor(total / step + 1e-9) * step, n - lo, step)]
  }
  /** Takes the whole book off this class's plan, after asking. Lesson plans already written keep their words. */
  const takeOff = async (pl: CurriculumPlacement) => {
    const name = labelOf(pl), own = isOwnSeries(seriesOf(bookOf(pl))?.name), n = rowsOf(pl.id).length
    const ok = await confirmDialog({
      title: ko ? '이 책을 계획에서 뺄까요?' : `Take ${name} off the plan?`,
      message: ko
        ? `${name}을(를) ${pl.english_class} ${pl.grade}학년 ${pl.academic_year} 계획에서 뺍니다${n ? ` (단원 ${n}개)` : ''}.${own ? ' 직접 만든 책이라 단원도 함께 지워집니다.' : ' Books by class에서도 빠집니다.'} 이미 쓴 레슨 플랜은 그대로입니다.`
        : `${name} comes off ${pl.english_class} Grade ${pl.grade}’s ${pl.academic_year} plan${n ? `, with its ${n} ${n === 1 ? 'unit' : 'units'}` : ''}.${own ? ' The teachers made this book, so its units are deleted too.' : ' It also comes off Books by class.'} Lesson plans already written keep their words.`,
      confirmLabel: ko ? '빼기' : 'Take off', danger: true,
    })
    if (!ok) return
    setSaving(true)
    try {
      const err = await takeBookOff(pl, { books: p.books, series: p.series }, `${name} · ${pl.english_class} G${pl.grade}`)
      await p.reload()
      if (err) showToast(err); else showToast(ko ? `${name}을(를) 계획에서 뺐습니다` : `${name} is off the plan`)
    } finally { setSaving(false) }
  }

  const openBookPop = (e: React.MouseEvent, pl: CurriculumPlacement) => {
    const rc = (e.currentTarget as HTMLElement).getBoundingClientRect()
    setRvPop(null)
    setBookPop(bookPop?.plId === pl.id ? null : { plId: pl.id, x: rc.left, y: rc.bottom + 6 })
  }
  /** A line's books in the books column: each name (editors click it for its menu), and any aim date with how far after it the book ends. */
  const names = (r: Row) => {
    const pls = plsOf(r), starts = startsOn(r.grade, r.strand)
    const aims = pls.map(pl => { const a = aimOf(pl, starts.get(pl.id) ?? 0, spanOf(pl)); return a ? { pl, after: a.after } : null }).filter((x): x is { pl: CurriculumPlacement; after: number } => !!x)
    // Several books of one series on a line (Science of Reading levels, Into Reading 1 and 2): one label with the series' name;
    // clicking it lists the books, each opening its own menu.
    const oneSeries = pls.length > 1 && pls.every(pl => bookOf(pl)?.series_id === bookOf(pls[0])?.series_id)
    const bookChip = (pl: CurriculumPlacement) => {
      const tone = bookTone(seriesOf(bookOf(pl))?.color), on = bookPop?.plId === pl.id
      const inner = <>
        <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: tone.alt, boxShadow: `inset 0 0 0 1px ${tone.text}` }} />
        <span className="min-w-0 flex-1 line-clamp-2 break-words text-[length:calc(12.5px*var(--ts))] font-medium text-ink leading-tight">{pls.length > 1 ? shortOf(pl) : labelOf(pl)}</span>
        {(pls.length > 1 || pl.term !== 'year') && <span className="shrink-0 text-[length:calc(11px*var(--ts))] font-semibold px-1 rounded bg-paper-3 text-ink-2">{TERM_TAG[pl.term]}</span>}
      </>
      return canEdit
        ? <button key={pl.id} data-pop onClick={e => openBookPop(e, pl)} aria-expanded={on} title={`${labelOf(pl)} · ${ko ? TERM_LABEL[pl.term].ko : TERM_LABEL[pl.term].en}: ${ko ? '눌러서 길이를 되돌리거나 계획에서 빼기' : 'click to reset its lengths or take it off the plan'}`}
            className={`min-w-0 flex-1 flex items-center gap-1.5 min-h-7 py-0.5 px-1.5 rounded border text-left ${on ? 'border-ink bg-surface' : 'border-rule bg-surface hover:border-rule-2'}`}>{inner}</button>
        : <div key={pl.id} title={labelOf(pl)} className="min-w-0 flex-1 flex items-center gap-1.5 min-h-7 py-0.5 px-1.5">{inner}</div>
    }
    const seriesLabel = () => {
      const se = seriesOf(bookOf(pls[0])), tone = bookTone(se?.color), on = !!linePop && linePop.ids[0] === pls[0].id
      const inner = <>
        <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: tone.alt, boxShadow: `inset 0 0 0 1px ${tone.text}` }} />
        <span className="min-w-0 flex-1 line-clamp-2 break-words text-[length:calc(12.5px*var(--ts))] font-medium text-ink leading-tight">{se?.name || '?'}</span>
      </>
      const title = pls.map(labelOf).join(' · ')
      return canEdit
        ? <button data-pop onClick={e => { const rc = (e.currentTarget as HTMLElement).getBoundingClientRect(); setRvPop(null); setBookPop(null); setLinePop(on ? null : { ids: pls.map(x => x.id), x: rc.left, y: rc.bottom + 6 }) }} aria-expanded={on} title={title}
            className={`min-w-0 flex-1 flex items-center gap-1.5 min-h-7 py-0.5 px-1.5 rounded border text-left ${on ? 'border-ink bg-surface' : 'border-rule bg-surface hover:border-rule-2'}`}>{inner}</button>
        : <div title={title} className="min-w-0 flex-1 flex items-center gap-1.5 min-h-7 py-0.5 px-1.5">{inner}</div>
    }
    return (
      <div className="flex flex-col justify-center gap-0.5 min-w-0 w-full">
        <div className="flex items-center gap-1.5 min-w-0 w-full">
          {oneSeries ? seriesLabel() : pls.map(bookChip)}
        </div>
        {aims.length > 0 && (
          <span className="truncate pl-1.5 text-[length:calc(11px*var(--ts))] text-ink-3 leading-tight" title={aims.map(a => `${labelOf(a.pl)}: ${fmtDay(a.pl.aim_date!)}`).join(' · ')}>
            {aims.map(a => `${pls.length > 1 ? shortOf(a.pl) + ' ' : ''}${ko ? '목표' : 'aim'} ${fmtDay(a.pl.aim_date!)}${a.after ? (ko ? ` · ${num(a.after)}주 뒤` : ` · ${num(a.after)} wk after it`) : ''}`).join(' · ')}
          </span>
        )}
      </div>
    )
  }

  // Week numbers: per term, Week 1 again in the fall. The header is the school's: only a week off for every grade (a school holiday, or before the curriculum
  // starts) gets none; a week off for some grades keeps its number and is hatched in their lanes. Folding grades never changes it.
  const weekNo = schoolWeekLabels(weeks.map((_, i) => i < springCols ? 'spring' as const : 'fall' as const), GRADES.map(g => hol[g]?.cols ?? new Set<number>()))
  const weekForms = (n: number) => ko ? [`${n}주차`, `${n}주`, String(n)] : [`Week ${n}`, `W ${n}`, String(n)]
  // Year view numbers only Week 1, 5, 9... of each term (every number would collide), each with the room of the weeks up to the next; Spring and Fall number every week.
  const yearView = zoom === 'year'
  const weekEvery = yearView ? YEAR_WEEK_EVERY : 1
  const shownCols = sparseWeekCols(weekNo, weekEvery).filter(i => i >= c0 && i < c1)
  /** Columns from a numbered week to the next one shown: a term's last number, closer to the next term's Week 1, is clipped there. */
  const weekRoom = new Map(shownCols.map((i, k) => [i, Math.max(1, Math.min(weekEvery, (shownCols[k + 1] ?? c1) - i))] as const))
  // One form for the whole row (the widest number in the usual spacing decides), so it never reads Week 9 next to W 10.
  const weekLevel = levelForAll([weekForms(Math.max(1, ...weekNo.map(n => n ?? 0)))], [trackW / WC * weekEvery - 6], t => textWidth(t, fontPx))
  // Month names: in Year view a new month within MONTH_GAP columns takes the place of the name before it, so names never overlap
  // nor sit over a later month's weeks; fall's first week is always named (the weeks jump there).
  const monthCols = monthLabelCols(weeks.map(w => w.monday), c0, c1, yearView ? MONTH_GAP : 1, [springCols])
  /** The year header: spring and fall, months, the week numbers (the Monday's date on hover), and the level tests. */
  const header = (
    <div className="absolute inset-0 overflow-hidden" style={{ marginRight: TRACK_PAD }}>
      {c0 === 0 && <span className="absolute top-1 text-[length:calc(11.5px*var(--ts))] font-semibold text-ink whitespace-nowrap" style={{ left: 2 }}>{ko ? '봄 학기' : 'Spring'}{assumed.spring && <span className="font-normal text-ink-3"> · {ko ? '날짜 가정*' : 'dates assumed*'}</span>}</span>}
      {springCols >= c0 && springCols < c1 && <span className="absolute top-1 text-[length:calc(11.5px*var(--ts))] font-semibold text-ink whitespace-nowrap" style={{ left: `calc(${pos(springCols)} + 4px)` }}>{ko ? '가을 학기' : 'Fall'}{assumed.fall && <span className="font-normal text-ink-3"> · {ko ? '날짜 가정*' : 'dates assumed*'}</span>}</span>}
      {monthCols.map(i => <span key={'m' + i} className={`absolute top-[20px] text-[length:calc(11px*var(--ts))] text-ink-3 whitespace-nowrap ${yearView ? 'pl-[3px] border-l border-rule' : ''}`} style={{ left: yearView ? pos(i) : `calc(${pos(i)} + 2px)` }}>{fmtMonth(weeks[i].monday)}</span>)}
      {weeks.slice(c0, c1).map((w, j) => {
        const i = c0 + j, n = weekNo[i], off = n === null ? hol[GRADES[0]]?.names.get(i + 1) : undefined
        const when = `${fmtDay(w.monday)}${off ? ` · ${off}` : ''}`
        // Year view: every week keeps its Monday on hover (an empty hit area); the numbers drawn over them let the pointer through.
        if (yearView) return <Fragment key={'w' + i}>
          <span title={when} className="absolute top-[36px] h-[16px]" style={{ left: pos(i), width: colWidth }} />
          {weekRoom.has(i) && <span className="absolute top-[36px] px-0.5 text-[length:calc(11px*var(--ts))] text-ink-3 leading-tight whitespace-nowrap overflow-hidden tabular-nums pointer-events-none" style={{ left: pos(i), width: `${((weekRoom.get(i) ?? 1) / WC) * 100}%` }}>{n === null ? '' : weekForms(n)[weekLevel]}</span>}
        </Fragment>
        return <span key={'w' + i} title={when} className="absolute top-[36px] px-0.5 text-[length:calc(11px*var(--ts))] text-ink-3 leading-tight whitespace-nowrap overflow-hidden tabular-nums border-l border-rule/60" style={{ left: pos(i), width: colWidth }}>{n === null ? '' : weekForms(n)[weekLevel]}</span>
      })}
      {pins.filter(pn => inWin(pn.col)).map(pn => <span key={pn.label} className="absolute bottom-1 -translate-x-1/2 text-[length:calc(11px*var(--ts))] font-semibold text-ink whitespace-nowrap" style={{ left: pos(pn.col) }} title={`${pn.label} · ${fmtDay(pn.date)}`}>{pn.label}</span>)}
    </div>
  )

  return (
    <div className="flex flex-col gap-3">
      {/* The class (its pills, or ← →), the other classes, zoom and year */}
      <div className="flex items-center gap-x-3 gap-y-2 flex-wrap">
        <h2 className="font-display text-[length:calc(26px*var(--ts))] leading-none text-ink inline-flex items-center gap-2 m-0 min-w-[150px]">
          <span className="w-2.5 h-2.5 rounded-full" style={{ background: classDot(cls as any) }} />{cls}
        </h2>
        <div role="group" aria-label={ko ? '반' : 'Class'} title={ko ? '← → 키로도 반을 바꿀 수 있습니다' : 'The ← → keys switch class too'} className="flex gap-1 flex-wrap">
          {PLACED_ENGLISH_CLASSES.map(c => (
            <button key={c} onClick={() => setCls(c)} aria-pressed={cls === c} className={`h-7 px-2 rounded-full inline-flex items-center gap-1.5 text-[length:calc(12px*var(--ts))] ${cls === c ? 'bg-ink text-paper' : 'border border-rule-2 text-ink-2 hover:text-ink'}`}>
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: classDot(c as any) }} />{c}
            </button>
          ))}
        </div>
        {saving && <Loader2 size={13} className="animate-spin text-ink-3" aria-label={ko ? '저장 중' : 'Saving'} />}
        {!canEdit && <span className="text-[length:calc(12px*var(--ts))] text-ink-3">{ko ? '보기 전용' : 'Read only'}</span>}
        <span className="flex-1" />
        <label className="inline-flex items-center gap-1.5 text-[length:calc(12.5px*var(--ts))] text-ink-2 cursor-pointer select-none">
          <input type="checkbox" checked={others} onChange={e => setOthers(e.target.checked)} className="accent-[rgb(var(--accent))]" />
          {ko ? '같은 책을 쓰는 다른 반 보기' : 'Show other classes on my books'}
        </label>
        <div role="group" aria-label={ko ? '보기' : 'Zoom'} className="inline-flex rounded border border-rule-2 overflow-hidden">
          {ZOOMS.map(z => <button key={z} onClick={() => setZoom(z)} aria-pressed={zoom === z} className={`h-8 px-3 text-[length:calc(12.5px*var(--ts))] ${z !== 'year' ? 'border-l border-rule-2' : ''} ${zoom === z ? 'bg-ink text-paper' : 'text-ink-2 hover:text-ink'}`}>{ZOOM_LABEL[z]}</button>)}
        </div>
        <select aria-label={ko ? '학년도' : 'Year'} value={theYear} onChange={e => onYear(e.target.value)} className={sel}>{years.map(y => <option key={y} value={y}>{y}</option>)}</select>
      </div>

      <div className="flex gap-3 items-start">
        <PlanSidebar p={p} cls={cls} year={theYear} grade={sbGrade} onGrade={pickSbGrade} canEdit={canEdit} ko={ko} me={currentTeacher?.id || ''} fail={fail} anchors={drift.anchors} />
        {/* One table: a section per grade, a line per subject with its books across the year */}
        <section ref={tableRef} className="flex-1 min-w-0 border border-rule rounded bg-surface overflow-x-auto">
          {!drift.live ? <Loading rows={5} /> : <div className="min-w-[860px]" role="table" aria-label={ko ? `${cls} 학급 계획` : `${cls} class plan`}>
            <div role="row" className="grid border-b border-rule bg-paper text-[length:calc(11.5px*var(--ts))] text-ink-3" style={{ gridTemplateColumns: COLS }}>
              <div role="columnheader" className="px-2 pb-1.5 self-end">{ko ? `${theYear} 교재` : `${theYear} books`}</div>
              <div role="columnheader" className="relative h-[72px]">{header}</div>
            </div>
            {GRADES.map(g => {
              const isOpen = openGrades.includes(g)
              const gRows = rows.filter(r => r.grade === g)
              const gPls = gRows.flatMap(plsOf)
              const headH = isOpen || !gRows.length ? 32 : Math.max(32, 14 + gRows.length * (STRIP + 2))
              return (
                <Fragment key={g}>
                  <div role="row" className="grid border-b border-rule border-t border-t-rule-2 bg-paper/60" style={{ gridTemplateColumns: COLS, height: headH }}>
                    <div role="cell" className="px-1 flex items-center gap-1 min-w-0">
                      <button onClick={() => toggleGrade(g)} aria-expanded={isOpen} aria-label={ko ? `${g}학년 ${isOpen ? '접기' : '펴기'}` : `${isOpen ? 'Fold' : 'Open'} Grade ${g}`}
                        className="shrink-0 px-1 rounded font-display text-[length:calc(17px*var(--ts))] text-ink-2 hover:text-ink whitespace-nowrap">G{g} <span className="text-[length:calc(12px*var(--ts))]">{isOpen ? '▾' : '▸'}</span></button>
                      {/* Folded, the grade names its books (an open grade shows them on its lines). */}
                      {!gPls.length
                        ? <span className="text-[length:calc(12px*var(--ts))] text-ink-3 truncate">{ko ? '아직 교재가 없습니다' : 'No books yet'}</span>
                        : !isOpen && <span className="min-w-0 truncate text-[length:calc(11.5px*var(--ts))] text-ink-3" title={gPls.map(labelOf).join(' · ')}>{gPls.map(labelOf).join(' · ')}</span>}
                    </div>
                    <div role="cell" className="relative">
                      <div className="absolute inset-0 overflow-hidden" style={{ marginRight: TRACK_PAD }}>
                        {backdrop(g)}
                        {!isOpen && strips(g, gRows)}
                      </div>
                    </div>
                  </div>
                  {isOpen && gRows.map(r => (
                    <Fragment key={r.key}>
                    <div role="row" className="grid border-b border-rule" style={{ gridTemplateColumns: COLS, minHeight: tall(r) ? TALL_ROW : hasAim(r) ? 58 : 48 }}>
                      {/* One label column: the subject as a small heading over the line's books. */}
                      <div role="cell" className="px-2 py-1 flex flex-col justify-center min-w-0">
                        <span className="px-1.5 text-[length:calc(11px*var(--ts))] uppercase tracking-wide text-ink-3 leading-tight">{ownLine(r) ? MY_UNITS : ko ? STRAND_LABEL[r.strand].ko : STRAND_LABEL[r.strand].en}</span>
                        {names(r)}
                      </div>
                      <div role="cell" className="relative">{lane(r)}</div>
                    </div>
                    {othersRows(r)}
                    </Fragment>
                  ))}
                  {isOpen && openBar && openBar.grade === g && (() => {
                    const pl = mine.find(x => x.id === openBar.plId)
                    if (!pl) return null
                    const all = rowsOf(pl.id), from = all.findIndex(x => x.id === openBar.ids[0])
                    if (from < 0) return null
                    const alive = openBar.ids.map(id => all.findIndex(x => x.id === id)).filter(i => i >= 0)
                    // A re-anchored (or cut) book: the panel reads the unit's weeks as drawn; its review buttons show the review as saved.
                    const dr = drawnOf(pl), an = anchorOf(pl), h = hol[pl.grade]
                    const rowsShown = an || dr.cut ? all.map((x, i) => ({ ...x, weeks: dr.weeks[i] ?? x.weeks })) : all
                    // Its weeks in the header's numbering: the first and last columns the unit is drawn in.
                    const a0 = dr.start + sumOf(dr.weeks.slice(0, from)) + sumOf(dr.reviews.slice(0, from)), wk0 = dr.weeks[from] ?? 0
                    const colA = Math.floor(edgeL(a0, h) + 1e-9) + 1, colZ = Math.ceil(edgeR(a0 + wk0, h) - 1e-9)
                    const nA = colA >= 1 && colA <= N ? weekNo[colA - 1] : null, nZ = colZ >= 1 && colZ <= N ? weekNo[colZ - 1] : null
                    const weekSpan = wk0 > 1e-9 && nA !== null && nZ !== null ? { from: nA, to: nZ, fromFall: colA > springCols, toFall: colZ > springCols } : null
                    // We're on this now marks this week: only when this week is one of the year shown.
                    const thisMonday = mondayOf(localToday())
                    return <div role="row"><div role="cell"><UnitPanel p={p} pl={pl} rows={rowsShown} from={from} to={Math.max(...alive)} canEdit={canEdit} ko={ko} onClose={() => setOpenBar(null)} fail={fail} weekSpan={weekSpan}
                      anchor={an?.anchor} tapsMissing={drift.tapsMissing} canTap={weeks.some(w => w.monday === thisMonday)} onTapsChanged={drift.reload} /></div></div>
                  })()}
                </Fragment>
              )
            })}
          </div>}
        </section>
      </div>

      <p className="shrink-0 text-[length:calc(11.5px*var(--ts))] text-ink-3 leading-relaxed max-w-[75ch]">
        {ko ? '같은 줄의 교재는 앞 교재가 끝나는 곳에서 이어집니다. 끄는 동안 점선 테두리 = 제안 길이 · 한 해 보기에서 파닉스는 단원군별로, 봄·가을 보기에서는 패턴별로 · 줄무늬 = 복습 주 · 회색 빗금 = 휴일 주와 교재 시작 전 주 · 세로 점선 = 레벨 테스트 · 굵은 점선 = 목표일.' : 'Books on one line follow on: each starts where the one before it ends. While you drag a book, a dashed outline shows its suggested length. In Year view phonics is drawn by section (Spring or Fall shows every pattern). Striped = review weeks. Grey hatching = holiday weeks, and weeks before the curriculum starts (Settings). Vertical dashes = level tests, tagged with the unit each book is on; a heavier dashed line = a book’s aim date.'}
        {canEdit
          ? (ko ? ' 책 끝을 끌면 마지막 단원만 늘거나 줄어듭니다. 두 단원 사이 선을 끌면 그 두 단원끼리 시간을 주고받고, 뒤 단원과 책 끝은 그대로입니다. 한 해 보기에서 파닉스 단원군은 그 단원들이 고르게 나눕니다(반 주가 될 수 있음). 단원을 끌면 길이는 그대로 옮겨지고 앞뒤 단원이 시간을 맞춥니다. 학기 사이(봄·가을 경계)와 학기 끝 가까이에서는 정확히 그 선에 맞춰집니다. 단원을 누르면 자세한 내용과 복습 주를 볼 수 있습니다.' : ' Drag a book’s end to stretch or squeeze its last unit only. Drag the line between two units to trade time between those two; the units after and the book’s end stay put. In Year view a phonics section’s units share its change (they may become half weeks). Drag a unit to move it: it keeps its length, and the units either side give or take the time. Near the semester break or the term end, an edge lands exactly on it. Click a unit to see its details and add a review week after it; click a review block to change it or take it off.')
          : (ko ? ' 이 반의 담임 선생님과 관리자만 바꿀 수 있습니다.' : ' Only this class’s teacher, admin and head teachers change this plan.')}
      </p>

      {/* ←/→ held at the term end: read out politely; shown by the grip like the drag readout */}
      <p className="sr-only" role="status" aria-live="polite">{keyStop?.text || ''}</p>
      {keyStop && (
        <div aria-hidden className="fixed z-[90] pointer-events-none rounded bg-ink text-paper px-3 py-2 text-[length:calc(12px*var(--ts))] leading-snug shadow-lg max-w-[320px]"
          style={{ left: Math.min(keyStop.x + 8, (typeof window !== 'undefined' ? window.innerWidth : 1200) - 330), top: Math.max(8, keyStop.y - 40) }}>
          <b className="text-warn-soft">{keyStop.text}</b>
        </div>
      )}

      {/* Live readout while dragging */}
      {tip && draft && (() => {
        const pl = mine.find(x => x.id === tip.pl)
        if (!pl) return null
        const h = hol[pl.grade]
        const segs = segsOf(pl)
        const dr = drawnOf(pl), rv = dr.reviews
        const w = dr.weeks, spans = w.map((x, i) => x + (rv[i] || 0)), total = sumOf(spans), sug = suggestedOf(pl.id) + sumOf(rowsOf(pl.id).map(reviewOf)), shift = dr.start
        const segName = (i: number) => { const sg = segs.find(s => i >= s.from && i <= s.to); return sg ? sg.labels[sg.labels.length - 1] : `#${i + 1}` }
        /** A bar's length now (its whole range, the class's units before where it is included), by any unit in it. */
        const lenOf = (i: number) => { const sg = segs.find(s => i >= s.from && i <= s.to); return sg ? sumOf(w.slice(sg.from, sg.to + 1)) : (w[i] ?? 0) }
        const mid = Math.ceil(w.length / 2)
        return (
          <div className="fixed z-[90] pointer-events-none rounded bg-ink text-paper px-3 py-2 text-[length:calc(12px*var(--ts))] leading-snug shadow-lg tabular-nums max-w-[320px]"
            style={{ left: Math.min(tip.x + 16, (typeof window !== 'undefined' ? window.innerWidth : 1200) - 330), top: Math.max(8, tip.y - 140) }}>
            <b>{labelOf(pl)}</b> · {num(total)} {ko ? '주' : 'wk'}<br />
            {held && drag && <><b className="text-warn-soft">{stoppedText(drag.stopBy)}</b><br /></>}
            {floorHit && drag?.kind === 'end' && <><b className="text-warn-soft">{ko ? `${segName(drag.bar[1])}은(는) 이미 ${num(lenOf(drag.bar[1]))}주입니다` : `${segName(drag.bar[1])} is already at ${num(lenOf(drag.bar[1]))} wk`}</b><br /></>}
            {drag?.kind === 'move' ? <>{segName(drag.k)} {ko ? '시작:' : 'starts after'} {whenEnds(shift + sumOf(spans.slice(0, drag.k)), h)} · {!drag.next ? (ko ? '책 끝이 함께 움직임' : 'the book’s end moves with it') : drag.group ? (ko ? '뒤 단원은 그대로' : 'the bars after stay put') : (ko ? '뒤 단원은 그대로' : 'the units after stay put')}<br /></>
              : drag?.kind === 'div' ? <>{segName(drag.k)}: {num(lenOf(drag.to ?? drag.k))} {ko ? '주' : 'wk'}{drag.next ? <> · {segName(drag.next[0])}: {num(lenOf(drag.next[0]))} {ko ? '주' : 'wk'} · {ko ? `${segName(drag.next[0])}이(가) 시간을 내주거나 받습니다` : `${segName(drag.next[0])} gives or takes the time`}</> : null}<br /></>
              : drag?.kind === 'end' ? <>{segName(drag.bar[1])}: {num(lenOf(drag.bar[1]))} {ko ? '주' : 'wk'}<br /></> : null}
            {segName(mid - 1)} {ko ? '끝:' : 'done by'} {whenEnds(shift + sumOf(spans.slice(0, mid - 1)) + w[mid - 1], h)} · {ko ? '끝나는 날:' : 'finishes'} {whenEnds(shift + total, h)}<br />
            {pins.map(pn => { const tag = tagAt(segs, spans, shift, h, pn.col, stopColOf(pl)); return tag ? <span key={pn.label}>{pn.label}: {tag === '✓' ? (ko ? '끝남' : 'finished') : tag}<br /></span> : null })}
            {Math.abs(total - sug) < 0.01 ? (ko ? '제안과 같음' : 'Same as suggested') : `${total > sug ? '+' : '−'}${num(Math.abs(total - sug))} ${ko ? '주 (제안' : 'wk vs suggested ('}${num(sug)})`}
          </div>
        )
      })()}
      {rvPop && (() => {
        const pl = mine.find(x => x.id === rvPop.plId)
        if (!pl) return null
        const rowsP = rowsOf(pl.id), ends = sectionEnds(rowsP, p.units), name = labelOf(pl)
        const opt = (wk: number, text: string) => <button key={wk} onClick={() => setReview([{ id: rvPop.rowId, review_weeks: wk }], `${name} · ${pl.english_class} G${pl.grade}`, pl)} aria-pressed={rvPop.now === wk} className={`h-7 px-2.5 rounded border text-[length:calc(12px*var(--ts))] ${rvPop.now === wk ? 'bg-ink text-paper border-ink' : 'border-rule-2 text-ink-2 hover:text-ink'}`}>{text}</button>
        const allSet = ends.length > 0 && ends.every(id => reviewOf(rowsP.find(r => r.id === id)!) > 0)
        return (
          <div data-pop role="dialog" aria-label={ko ? '복습 주' : 'Review weeks'} className="fixed z-[95] rounded border border-rule-2 bg-surface shadow-lg p-3 flex flex-col gap-2 w-[280px]"
            style={{ left: Math.max(8, Math.min(rvPop.x - 140, (typeof window !== 'undefined' ? window.innerWidth : 1200) - 290)), top: Math.min(rvPop.y, (typeof window !== 'undefined' ? window.innerHeight : 800) - 150) }}>
            <p className="m-0 text-[length:calc(12.5px*var(--ts))] text-ink">{ko ? '이 단원 뒤 복습:' : 'Review after'} <b>{rvPop.label}</b></p>
            <div className="flex gap-1.5 flex-wrap">{opt(0, ko ? '없음' : 'None')}{opt(0.5, ko ? '½주' : '½ wk')}{opt(1, ko ? '1주' : '1 wk')}{opt(2, ko ? '2주' : '2 wk')}</div>
            {rvPop.now > 0 && <button onClick={() => setReview([{ id: rvPop.rowId, review_weeks: 0 }], `${name} · ${pl.english_class} G${pl.grade}`, pl)} className="self-start inline-flex items-center gap-1 text-[length:calc(12px*var(--ts))] text-bad hover:underline"><Trash2 size={12} />{ko ? '이 복습 빼기' : 'Take this review off the plan'}</button>}
            {ends.length > 0 && <button onClick={() => setReview(ends.map(id => ({ id, review_weeks: allSet ? 0 : 1 })), `${name} · ${pl.english_class} G${pl.grade}`, pl)} className="self-start text-[length:calc(12px*var(--ts))] text-accent hover:underline">
              {allSet ? (ko ? `모든 단원군 뒤 복습 빼기 (${ends.length})` : `Take off the review after every section (${ends.length})`) : (ko ? `모든 단원군 뒤에 복습 1주 (${ends.length})` : `1 wk review after every section (${ends.length})`)}
            </button>}
          </div>
        )
      })()}
      {linePop && (
        <div data-pop role="menu" aria-label={ko ? '교재' : 'Books'} className="fixed z-[95] rounded border border-rule-2 bg-surface shadow-lg py-1 flex flex-col min-w-[220px]"
          style={{ left: Math.max(8, Math.min(linePop.x, (typeof window !== 'undefined' ? window.innerWidth : 1200) - 240)), top: linePop.y }}>
          {linePop.ids.map(id => mine.find(x => x.id === id)).filter((x): x is CurriculumPlacement => !!x).map(pl => (
            <button key={pl.id} role="menuitem" onClick={e => { const at = { x: linePop.x, y: linePop.y }; setLinePop(null); setBookPop({ plId: pl.id, x: at.x, y: at.y }); e.stopPropagation() }}
              className="flex items-center gap-2 px-3 py-1.5 text-left text-[length:calc(12.5px*var(--ts))] text-ink hover:bg-paper-2">
              <span className="min-w-0 flex-1 truncate">{labelOf(pl)}</span>
              <span className="shrink-0 text-[length:calc(11px*var(--ts))] font-semibold px-1 rounded bg-paper-3 text-ink-2">{TERM_TAG[pl.term]}</span>
            </button>
          ))}
        </div>
      )}
      {bookPop && (() => {
        const pl = mine.find(x => x.id === bookPop.plId)
        if (!pl) return null
        const rowsP = rowsOf(pl.id), suggested = suggestedWeeks(pl.id), same = changedWeeks(rowsP, suggested).length === 0
        const now = sumOf(rowsP.map(r => Math.max(0.5, Number(r.weeks) || 0)))
        const even = evenWeeks(pl), isEven = !even || changedWeeks(rowsP, toSave(pl, even)).length === 0
        return (
          <div data-pop role="dialog" aria-label={labelOf(pl)} className="fixed z-[95] rounded border border-rule-2 bg-surface shadow-lg p-3 flex flex-col gap-2 w-[280px]"
            style={{ left: Math.max(8, Math.min(bookPop.x, (typeof window !== 'undefined' ? window.innerWidth : 1200) - 290)), top: Math.min(bookPop.y, (typeof window !== 'undefined' ? window.innerHeight : 800) - 120) }}>
            <p className="m-0 text-[length:calc(12.5px*var(--ts))] text-ink"><b>{labelOf(pl)}</b> · {pl.english_class} G{pl.grade}</p>
            <p className="m-0 text-[length:calc(12px*var(--ts))] text-ink-3 tabular-nums">
              {!rowsP.length ? (ko ? '아직 계획에 단원이 없습니다.' : 'No units on the plan yet.') : same ? (ko ? `제안 길이 그대로입니다 (${num(now)}주).` : `At the suggested lengths (${num(now)} wk).`) : (ko ? `지금 ${num(now)}주 · 제안 ${num(sumOf(suggested))}주` : `Now ${num(now)} wk · suggested ${num(sumOf(suggested))} wk`)}
            </p>
            <button disabled={same || saving} onClick={() => { setBookPop(null); void save(pl, suggested, 'reset to suggested lengths on the class plan') }}
              className={`${btn} self-start disabled:opacity-40`}><RotateCcw size={12} />{ko ? '제안 길이로 되돌리기' : 'Reset to suggested lengths'}</button>
            <button disabled={isEven || saving} onClick={() => { setBookPop(null); if (even) void save(pl, toSave(pl, even), 'units spaced evenly on the class plan') }}
              title={ko ? '책의 길이는 그대로, 단원마다 같은 주 수로 나눕니다' : 'Keeps the book’s length and gives every unit the same number of weeks'}
              className={`${btn} self-start disabled:opacity-40`}><Columns3 size={12} aria-hidden />{ko ? '단원 길이 똑같이 나누기' : 'Space the units evenly'}</button>
            <div className="border-t border-rule pt-2">
              <button disabled={saving} onClick={() => { setBookPop(null); void takeOff(pl) }}
                className={`${btnBase} border-rule-2 text-bad hover:bg-paper-2 self-start disabled:opacity-40`}><Trash2 size={12} aria-hidden />{ko ? '이 계획에서 빼기' : 'Take off this plan'}</button>
            </div>
          </div>
        )
      })()}
      {canEdit && mine.some(x => rowsOf(x.id).some(rr => Math.abs(Number(rr.weeks) - (p.units.find(u => u.id === rr.unit_id)?.default_weeks || 2)) > 1e-9)) && (
        <p className="text-[length:calc(11.5px*var(--ts))] text-ink-3 -mt-1 inline-flex items-center gap-1"><RotateCcw size={11} />{ko ? '교재 이름을 누르면 길이를 되돌리거나 계획에서 뺄 수 있습니다.' : 'Click a book’s name to reset its lengths or take it off the plan.'}</p>
      )}
    </div>
  )
}
