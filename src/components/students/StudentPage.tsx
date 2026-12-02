'use client'

import Loading from '@/components/brand/Loading'
import { goesByFrom } from '@/lib/phrases'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useApp } from '@/lib/context'
import { logActivity } from '@/lib/activity'
import { useViewLog } from '@/lib/useViewLog'
import { useStudentActions } from '@/hooks/useData'
import { supabase } from '@/lib/supabase'
import { loadClassTeacherMap } from '@/lib/classTeacherData'
import { withoutAwayDays } from '@/lib/calendarDays'
import { ALL_ENGLISH_CLASSES, GRADES, KOREAN_CLASSES, type Student, type EnglishClass, type Grade, type KoreanClass } from '@/types'
import { getKSTDateString, percentToLetter, formatHomeroom, classToColor, classToTextColor } from '@/lib/utils'
import WIDABadge from '@/components/shared/WIDABadge'
import BehaviorLadderPanel from '@/components/behavior/BehaviorLadderPanel'
import BehaviorTracker from '@/components/behavior/BehaviorTracker'
import WidaSupport from './WidaSupport'
import {
  AboutTab, AcademicHistoryTab, ReadingTabInModal, AttendanceTabInModal, StandardsMasteryTab,
  StudentGroupsTab, GoalsTab, WIDAPerformanceInsight, ClassTransferHistory, buildStudentPDFHtml,
} from './StudentsView'
import { ArrowLeft, ChevronRight, Loader2, Pencil, Plus, Printer, Trash2 } from 'lucide-react'
import { LineChart, Bars, Sparkline } from '@/components/charts'
import { DOMAINS, DOMAIN_LABELS } from '@/types'
import { calculateWeightedAverage, domainLabel } from '@/lib/utils'
import { loadAssessmentWeights } from '@/lib/assessmentWeights'
import { CWPM_BENCHMARKS } from '@/components/reading/ReadingLevelsView'
import PhonicsSummary from '@/components/reading/PhonicsSummary'
import { loadLevelTestReadingRecords, mergeReadingRecords } from '@/lib/readingRecords'
import { itemsForDomain, touchesDomain } from '@/lib/domainSplit'
import { reviewReason } from '@/lib/reviewReason'

// ─── Student page ────────────────────────────────────────────────
// One address per student, /students/<id>. A rail on the left holds the
// facts you always want and a section list that follows the scroll; the body
// is every section in order of how often teachers look at it. No tabs.
//
// A section with nothing in it folds to one quiet line (its name, "none yet"
// and its add action), so a new student's page is a short list rather than
// a long stack of empty boxes. A section with records opens by default, and
// the teacher can fold it from its heading; that choice is remembered per
// section in this browser, for every student. Folded sections stay mounted,
// so a half-typed note survives folding, and so each one can say how many
// records it holds (which is how the page knows it is empty).

// Which components report the record count of each section.
const REPORTERS: Record<string, string[]> = {
  behavior: ['behavior'], grades: ['grades'], reading: ['reading', 'phonics'], attendance: ['attendance'],
  standards: ['standards'], leveltests: ['leveltests'], support: ['wida'], goals: ['goals'], groups: ['groups'], notes: ['notes', 'transfers'],
}
const SECTION_IDS = Object.keys(REPORTERS)
const FOLD_KEY = 'daewoo_student_sections_folded'
type SectionState = 'unknown' | 'empty' | 'data'


interface Facts {
  overall: number | null; attendanceRate: number | null; absences: number; tardies: number
  cwpm: number | null; readingLevel: string | null; readingDate: string | null
  placement: string | null; placementTest: string | null; behavior30: number
}

export default function StudentPage({ studentId }: { studentId: string }) {
  const { language: lang, currentTeacher, showToast, confirmDialog, activeSemester } = useApp()
  const { updateStudent } = useStudentActions()
  const router = useRouter()
  const [student, setStudent] = useState<Student | null>(null)
  const [missing, setMissing] = useState(false)
  const [facts, setFacts] = useState<Facts | null>(null)
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<any>({})
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [active, setActive] = useState('behavior')
  // Record counts as each section reports them; open/closed overrides for this
  // visit; folds the teacher chose (remembered); presses of a folded "+ Add".
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [forced, setForced] = useState<Record<string, boolean>>({})
  const [folded, setFolded] = useState<Record<string, boolean>>({})
  const [addSig, setAddSig] = useState<Record<string, number>>({})
  // What is on screen, for the activity log.
  useViewLog(student ? `Student · ${student.english_name} · ${student.english_class} · Grade ${student.grade} · ${active}${editing ? ' · editing details' : ''}` : null)

  const load = async () => {
    const { data } = await supabase.from('students').select('*, teachers ( name )').eq('id', studentId).single()
    if (!data) { setMissing(true); return }
    setStudent({ ...(data as any), teacher_name: (data as any).teachers?.name || '' })
  }
  useEffect(() => { load() }, [studentId])

  // The rail's facts: one round of queries, scoped to the active semester where it makes sense.
  useEffect(() => {
    if (!student) return
    let cancelled = false
    ;(async () => {
      const today = getKSTDateString()
      const semStart = activeSemester?.start_date || `${new Date().getFullYear()}-01-01`
      const thirtyAgo = new Date(Date.now() - 30 * 86400000).toISOString().split('T')[0]
      const [sg, att, rd, pl, beh, lt] = await Promise.all([
        activeSemester ? supabase.from('semester_grades').select('calculated_grade, final_grade').eq('student_id', student.id).eq('semester_id', activeSemester.id).eq('domain', 'overall').maybeSingle() : Promise.resolve({ data: null }),
        supabase.from('attendance').select('status, date').eq('student_id', student.id).gte('date', semStart).lte('date', today),
        supabase.from('reading_assessments').select('cwpm, reading_level, date').eq('student_id', student.id).order('date', { ascending: false }).limit(1),
        supabase.from('level_test_placements').select('final_placement, level_tests ( name )').eq('student_id', student.id).order('created_at', { ascending: false }).limit(1),
        supabase.from('behavior_logs').select('id', { count: 'exact', head: true }).eq('student_id', student.id).gte('date', thirtyAgo),
        loadLevelTestReadingRecords(student.id),
      ])
      if (cancelled) return
      const latestReading = mergeReadingRecords(rd.data || [], lt)[0]
      const rows = await withoutAwayDays((att.data || []) as { status: string; date: string }[], student.grade)
      const present = rows.filter(r => r.status === 'present').length, tardy = rows.filter(r => r.status === 'tardy').length, absent = rows.filter(r => r.status === 'absent').length
      const g: any = (sg as any).data
      const r: any = latestReading
      const p: any = pl.data?.[0]
      setFacts({
        overall: g ? (g.final_grade ?? g.calculated_grade ?? null) : null,
        attendanceRate: rows.length ? Math.round(((present + tardy) / rows.length) * 100) : null, absences: absent, tardies: tardy,
        cwpm: r?.cwpm ?? null, readingLevel: r?.reading_level ?? null, readingDate: r?.date ?? null,
        placement: p?.final_placement ?? null, placementTest: p?.level_tests?.name ?? null,
        behavior30: (beh as any).count || 0,
      })
    })()
    return () => { cancelled = true }
  }, [student?.id, activeSemester?.id])

  useEffect(() => {
    try { const v = JSON.parse(localStorage.getItem(FOLD_KEY) || '{}'); if (v && typeof v === 'object' && !Array.isArray(v)) setFolded(v) } catch {}
  }, [])
  useEffect(() => { setCounts({}); setForced({}); setAddSig({}) }, [student?.id])

  const report = (key: string) => (n: number) => setCounts(c => c[key] === n ? c : { ...c, [key]: n })
  const stateOf = (id: string): SectionState => {
    const keys = REPORTERS[id]
    if (keys.some(k => counts[k] == null)) return 'unknown'
    return keys.some(k => counts[k] > 0) ? 'data' : 'empty'
  }
  const isOpen = (id: string) => forced[id] ?? (stateOf(id) === 'data' && !folded[id])
  const remember = (id: string, fold: boolean) => {
    const next = { ...folded }
    if (fold) next[id] = true; else delete next[id]
    setFolded(next)
    try { localStorage.setItem(FOLD_KEY, JSON.stringify(next)) } catch {}
  }
  // Only a fold of a section with records is remembered: an empty section is
  // folded anyway, and opening one to add the first goal says nothing about
  // how the teacher wants Goals on the next student.
  const toggle = (id: string) => {
    const next = !isOpen(id)
    setForced(f => ({ ...f, [id]: next }))
    if (stateOf(id) === 'data') remember(id, !next)
  }
  const scrollTo = (id: string) => requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById(`sec-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })))
  const goTo = (id: string) => { if (!isOpen(id)) setForced(f => ({ ...f, [id]: true })); scrollTo(id) }
  const startAdd = (id: string) => { setForced(f => ({ ...f, [id]: true })); setAddSig(a => ({ ...a, [id]: (a[id] || 0) + 1 })) }
  // Deleting the last goal while looking at Goals must not fold it away under
  // the teacher's hand: a section that empties while open stays open.
  const lastState = useRef<Record<string, SectionState>>({})
  useLayoutEffect(() => {
    const keep: Record<string, boolean> = {}
    for (const id of SECTION_IDS) {
      const st = stateOf(id)
      if (lastState.current[id] === 'data' && st === 'empty' && forced[id] == null && !folded[id]) keep[id] = true
      lastState.current[id] = st
    }
    if (Object.keys(keep).length) setForced(f => ({ ...f, ...keep }))
  }, [counts]) // eslint-disable-line react-hooks/exhaustive-deps

  // Section list follows the scroll.
  const sectionIds = SECTION_IDS
  useEffect(() => {
    const obs = new IntersectionObserver(entries => {
      const vis = entries.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
      if (vis[0]) setActive(vis[0].target.id.replace('sec-', ''))
    }, { rootMargin: '-140px 0px -60% 0px', threshold: 0 })
    sectionIds.forEach(id => { const el = document.getElementById(`sec-${id}`); if (el) obs.observe(el) })
    return () => obs.disconnect()
  }, [student?.id])

  const startEdit = () => {
    if (!student) return
    setForm({ english_name: student.english_name, korean_name: student.korean_name, grade: student.grade, korean_class: student.korean_class, class_number: student.class_number, english_class: student.english_class, is_transfer: (student as any).is_transfer || false, transfer_date: (student as any).transfer_date || '', pronoun: (student as any).pronoun || '', goes_by: (student as any).goes_by || '' })
    setEditing(true)
  }
  const saveEdit = async () => {
    if (!student) return
    setSaving(true)
    const updates: any = { ...form, teacher_id: (await loadClassTeacherMap())[form.english_class] || null, transfer_date: form.is_transfer ? (form.transfer_date || null) : null, pronoun: form.pronoun || null, goes_by: (form.goes_by || '').trim() || null }
    const { error } = await updateStudent(student.id, updates)
    setSaving(false)
    if (error) { showToast(`Error: ${error.message}`); return }
    showToast(lang === 'ko' ? '저장되었습니다' : 'Student updated'); logActivity('saved', `Student details · ${form.english_name || student.english_name} · ${form.english_class} · Grade ${form.grade}`); setEditing(false); load()
  }
  const exportPDF = async () => {
    if (!student) return
    showToast(lang === 'ko' ? '포트폴리오 생성 중…' : 'Generating student portfolio…')
    const [grades, semGrades, reading, behavior, attendance, comments, scaffolds, goals, assessments] = await Promise.all([
      supabase.from('grades').select('*, assessments(name, domain, date, max_score, standards, sections)').eq('student_id', student.id).order('created_at', { ascending: false }),
      supabase.from('semester_grades').select('*, semesters(name, type, academic_year)').eq('student_id', student.id),
      supabase.from('reading_assessments').select('*').eq('student_id', student.id).order('date', { ascending: true }),
      supabase.from('behavior_logs').select('*').eq('student_id', student.id).order('date', { ascending: false }).limit(100),
      supabase.from('attendance').select('*').eq('student_id', student.id).order('date', { ascending: false }).limit(200),
      supabase.from('comments').select('*, semesters(name, type, academic_year)').eq('student_id', student.id).eq('report_type', 'report_card'),
      supabase.from('student_scaffolds').select('domain, scaffold_text, effectiveness').eq('student_id', student.id).eq('is_active', true),
      supabase.from('student_goals').select('goal_text, goal_type, completed_at').eq('student_id', student.id).eq('is_active', true),
      supabase.from('assessments').select('id, name, domain, date, max_score, standards, sections').eq('english_class', student.english_class).eq('grade', student.grade),
    ])
    const html = buildStudentPDFHtml(student, { grades: grades.data || [], semesterGrades: semGrades.data || [], readingRecords: reading.data || [], behaviorLogs: behavior.data || [], attendanceRecords: attendance.data || [], comments: comments.data || [], scaffolds: scaffolds.data || [], goals: goals.data || [], assessments: assessments.data || [] })
    const w = window.open('', '_blank'); if (w) { w.document.write(html); w.document.close() }
  }
  const remove = async () => {
    if (!student) return
    const tables = ['semester_grades', 'grades', 'summative_scores', 'comments', 'reading_assessments', 'behavior_logs', 'attendance', 'level_test_scores', 'level_test_placements', 'student_scaffolds', 'student_goals', 'student_vocabulary', 'student_wida_levels', 'peer_observations', 'parent_communications', 'class_transfers']
    const counts: Record<string, number> = {}
    for (const t of tables) { try { const { count } = await supabase.from(t).select('*', { count: 'exact', head: true }).eq('student_id', student.id); if ((count || 0) > 0) counts[t] = count || 0 } catch {} }
    const total = Object.values(counts).reduce((a, b) => a + b, 0)
    const details = Object.entries(counts).map(([t, c]) => `${c} ${t.replace(/_/g, ' ')}`).join(', ')
    if (!await confirmDialog({ title: `Delete ${student.english_name}?`, message: total > 0 ? `This permanently removes ${total} linked records:\n${details}\n\nThis cannot be undone.` : 'This cannot be undone.', danger: true, confirmLabel: 'Delete' })) return
    setDeleting(true)
    const { error } = await supabase.from('students').delete().eq('id', student.id)
    setDeleting(false)
    if (error) { showToast(`Error: ${error.message}`); return }
    logActivity('deleted', `Student: ${student.english_name} (${student.english_class} · Grade ${student.grade}) and ${total} linked records`)
    showToast(`${student.english_name} deleted`); router.push('/students')
  }

  if (missing) return <div className="px-8 py-16 text-center"><p className="font-display text-[length:calc(26px*var(--ts))] text-ink">{lang === 'ko' ? '학생을 찾을 수 없습니다' : 'No such student'}</p><Link href="/students" className="text-accent underline text-[length:calc(13px*var(--ts))]">{lang === 'ko' ? '학생 명단으로' : 'Back to students'}</Link></div>
  if (!student) return <Loading kind="quiet" rows={5} />

  // Behavior first: it is what teachers open a student for most often.
  const sections: [string, string][] = [
    ['behavior', lang === 'ko' ? '행동' : 'Behavior'],
    ['grades', lang === 'ko' ? '성적' : 'Grades'], ['reading', lang === 'ko' ? '읽기' : 'Reading'], ['attendance', lang === 'ko' ? '출석' : 'Attendance'],
    ['standards', lang === 'ko' ? '기준' : 'Standards'], ['leveltests', lang === 'ko' ? '레벨 테스트' : 'Level tests'],
    ['support', lang === 'ko' ? 'WIDA · 스캐폴드' : 'WIDA and scaffolds'], ['goals', lang === 'ko' ? '목표' : 'Goals'], ['groups', lang === 'ko' ? '그룹' : 'Groups'],
    ['notes', lang === 'ko' ? '메모와 이력' : 'Notes and history'],
  ]
  const letter = facts?.overall != null ? percentToLetter(facts.overall) : null
  const fmtDate = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString(lang === 'ko' ? 'ko-KR' : 'en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  const fieldCls = 'h-9 px-3 bg-surface border border-rule-2 rounded text-[length:calc(13px*var(--ts))] text-ink w-full'

  return (
    <div className="px-4 sm:px-8 py-6">
      <Link href="/students" className="inline-flex items-center gap-1.5 text-[length:calc(12.5px*var(--ts))] text-ink-3 hover:text-ink mb-4"><ArrowLeft size={13} />{lang === 'ko' ? '학생 명단' : 'Students'}</Link>
      {student.needs_review && (
        <div className="mb-4 px-4 py-2.5 bg-warn-soft border border-rule rounded flex items-center justify-between gap-3 text-[length:calc(13px*var(--ts))] text-warn">
          <span>{reviewReason(student.notes) || (lang === 'ko' ? '검토 대상으로 표시된 학생입니다. 정보를 확인하세요.' : 'Flagged for review. Check the details are right.')}</span>
          <button onClick={async () => { const { error } = await supabase.from('students').update({ needs_review: false }).eq('id', student.id); if (!error) { showToast('Review flag cleared'); logActivity('edited', `Review flag cleared · ${student.english_name}`); load() } }} className="h-7 px-3 rounded bg-warn text-white text-[length:calc(12px*var(--ts))] font-semibold whitespace-nowrap">{lang === 'ko' ? '검토 완료' : 'Mark reviewed'}</button>
        </div>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-8">
        {/* Rail */}
        <aside className="lg:sticky lg:top-[140px] self-start space-y-4">
          <div>
            <h1 className="font-display text-[length:calc(30px*var(--ts))] leading-none text-ink">{student.english_name}</h1>
            <p className="ko-name text-[length:calc(15px*var(--ts))] text-ink-2 mt-1">{student.korean_name}</p>
          </div>
          <div className="flex flex-wrap gap-1.5 items-center">
            <span className="px-2 py-0.5 rounded-full text-[length:calc(12px*var(--ts))] font-semibold" style={{ backgroundColor: classToColor(student.english_class as EnglishClass), color: classToTextColor(student.english_class as EnglishClass) }}>{student.english_class}</span>
            <WIDABadge studentId={student.id} />
            {(student as any).is_transfer && <span className="px-2 py-0.5 rounded-full text-[length:calc(11.5px*var(--ts))] font-semibold bg-info-soft text-info">{lang === 'ko' ? '전학' : 'Transfer'}{(student as any).transfer_date ? ` · ${new Date((student as any).transfer_date).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}` : ''}</span>}
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[length:calc(12.5px*var(--ts))] tabular-nums">
            <dt className="text-ink-3">{lang === 'ko' ? '학년' : 'Grade'}</dt><dd className="text-ink font-medium">{student.grade} · {formatHomeroom(student)}</dd>
            <dt className="text-ink-3">{lang === 'ko' ? '담당' : 'Teacher'}</dt><dd className="text-ink font-medium">{student.teacher_name || '—'}</dd>
            <dt className="text-ink-3">{lang === 'ko' ? '종합' : 'Overall'}</dt><dd className="text-ink font-medium">{facts ? (facts.overall != null ? `${facts.overall.toFixed(1)}% · ${letter}` : '—') : '…'}</dd>
            <dt className="text-ink-3">{lang === 'ko' ? '출석' : 'Attendance'}</dt><dd className="text-ink font-medium">{facts ? (facts.attendanceRate != null ? `${facts.attendanceRate}% · ${facts.absences} ${lang === 'ko' ? '결석' : 'absent'}` : '—') : '…'}</dd>
            <dt className="text-ink-3">{lang === 'ko' ? '읽기' : 'Reading'}</dt><dd className="text-ink font-medium">{facts ? (facts.cwpm != null ? `${facts.cwpm} cwpm${facts.readingLevel ? ` · ${facts.readingLevel}` : ''}` : '—') : '…'}</dd>
            <dt className="text-ink-3">{lang === 'ko' ? '레벨 테스트' : 'Level test'}</dt><dd className="text-ink font-medium">{facts ? (facts.placement ? `${facts.placement}${facts.placementTest ? ` · ${facts.placementTest}` : ''}` : '—') : '…'}</dd>
            <dt className="text-ink-3">{lang === 'ko' ? '행동 (30일)' : 'Behavior · 30d'}</dt><dd className="text-ink font-medium">{facts ? `${facts.behavior30} ${lang === 'ko' ? '건' : facts.behavior30 === 1 ? 'log' : 'logs'}` : '…'}</dd>
          </dl>
          {/* Phones: the sections as one sideways-scrolling row of chips. */}
          <nav className="chip-scroll border-t border-rule-2 pt-3 sm:grid gap-1 sm:gap-0.5 text-[length:calc(12.5px*var(--ts))]" aria-label="Sections">
            {/* A section with nothing in it reads quieter here too, so where the records are shows at a glance. */}
            {sections.map(([id, l]) => <a key={id} href={`#sec-${id}`} onClick={e => { e.preventDefault(); goTo(id) }} aria-current={active === id ? 'location' : undefined} className={`px-2 py-1 max-sm:px-3 max-sm:inline-flex max-sm:items-center max-sm:rounded-full max-sm:border max-sm:border-rule-2 rounded transition-colors ${active === id ? 'bg-accent-light text-accent font-semibold' : stateOf(id) === 'empty' ? 'text-ink-3 hover:text-ink-2 hover:bg-paper-2' : 'text-ink-2 hover:text-ink hover:bg-paper-2'}`}>{l}{stateOf(id) === 'empty' && <span className="sr-only">{lang === 'ko' ? ' (아직 없음)' : ' (none yet)'}</span>}</a>)}
          </nav>
          <div className="border-t border-rule-2 pt-3 flex flex-wrap gap-2 sm:grid sm:gap-1.5">
            <button onClick={editing ? () => setEditing(false) : startEdit} className="h-8 max-sm:h-11 px-3 rounded border border-rule-2 text-[length:calc(12.5px*var(--ts))] text-ink hover:border-ink-3 inline-flex items-center gap-1.5"><Pencil size={12} />{editing ? (lang === 'ko' ? '편집 취소' : 'Cancel edit') : (lang === 'ko' ? '정보 수정' : 'Edit details')}</button>
            <button onClick={exportPDF} className="h-8 max-sm:h-11 px-3 rounded border border-rule-2 text-[length:calc(12.5px*var(--ts))] text-ink hover:border-ink-3 inline-flex items-center gap-1.5"><Printer size={12} />{lang === 'ko' ? '포트폴리오 PDF' : 'Export portfolio'}</button>
            {currentTeacher?.role === 'admin' && <button onClick={remove} disabled={deleting} className="h-8 max-sm:h-11 px-3 rounded text-[length:calc(12.5px*var(--ts))] text-ink-3 hover:text-bad inline-flex items-center gap-1.5">{deleting ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}{lang === 'ko' ? '학생 삭제' : 'Delete student'}</button>}
          </div>
        </aside>

        {/* Body. Below lg it is the full width, and is the containing block that
            clips: a screen-reader label in a clipped table (position: absolute,
            so its overflow-hidden box let it through) pushed the page 90px wide. */}
        <div key={student.id} className="min-w-0 max-lg:relative max-lg:overflow-x-clip">
          {editing && (
            <section className="mb-10 border border-rule-2 rounded-lg p-4 bg-paper-2 grid gap-3">
              <h2 className="font-display text-[length:calc(20px*var(--ts))] leading-none text-ink">{lang === 'ko' ? '학생 정보 수정' : 'Edit details'}</h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <label className="grid gap-1"><span className="eyebrow">{lang === 'ko' ? '영어 이름' : 'English name'}</span><input value={form.english_name} onChange={e => setForm({ ...form, english_name: e.target.value })} className={fieldCls} /></label>
                <label className="grid gap-1"><span className="eyebrow">{lang === 'ko' ? '한국어 이름' : 'Korean name'}</span><input value={form.korean_name} onChange={e => setForm({ ...form, korean_name: e.target.value })} className={fieldCls} /></label>
                <label className="grid gap-1"><span className="eyebrow">{lang === 'ko' ? '대명사' : 'Pronoun'}</span><select value={form.pronoun || ''} onChange={e => setForm({ ...form, pronoun: e.target.value })} className={fieldCls}><option value="">{lang === 'ko' ? '미설정' : 'not set'}</option><option value="he">he / his</option><option value="she">she / her</option><option value="they">they / their</option></select></label>
                <label className="grid gap-1"><span className="eyebrow">{lang === 'ko' ? '코멘트에 쓰는 이름' : 'Called (in comments)'}</span><input value={form.goes_by || ''} onChange={e => setForm({ ...form, goes_by: e.target.value })} placeholder={goesByFrom(form.english_name)} className={fieldCls} /></label>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <label className="grid gap-1"><span className="eyebrow">{lang === 'ko' ? '학년' : 'Grade'}</span><select value={form.grade} onChange={e => setForm({ ...form, grade: Number(e.target.value) as Grade })} className={fieldCls}>{GRADES.map(g => <option key={g} value={g}>{g}</option>)}</select></label>
                <label className="grid gap-1"><span className="eyebrow">{lang === 'ko' ? '한국 반' : 'Korean class'}</span><select value={form.korean_class} onChange={e => setForm({ ...form, korean_class: e.target.value as KoreanClass })} className={fieldCls}>{KOREAN_CLASSES.map(k => <option key={k} value={k}>{k}</option>)}</select></label>
                <label className="grid gap-1"><span className="eyebrow">{lang === 'ko' ? '번호' : 'Number'}</span><input type="number" min={1} max={35} value={form.class_number} onChange={e => setForm({ ...form, class_number: parseInt(e.target.value) || 1 })} className={fieldCls} /></label>
                <label className="grid gap-1"><span className="eyebrow">{lang === 'ko' ? '영어 반' : 'English class'}</span><select value={form.english_class} onChange={e => setForm({ ...form, english_class: e.target.value as EnglishClass })} className={fieldCls}>{ALL_ENGLISH_CLASSES.map(c => <option key={c} value={c}>{c}</option>)}</select></label>
              </div>
              <div className="flex items-center gap-4 flex-wrap">
                <label className="inline-flex items-center gap-2 text-[length:calc(13px*var(--ts))] text-ink-2"><input type="checkbox" checked={!!form.is_transfer} onChange={e => setForm({ ...form, is_transfer: e.target.checked, transfer_date: e.target.checked ? (form.transfer_date || getKSTDateString()) : '' })} />{lang === 'ko' ? '전학생' : 'Transfer student'}</label>
                {form.is_transfer && <input type="date" value={form.transfer_date || ''} onChange={e => setForm({ ...form, transfer_date: e.target.value })} className="h-8 px-2 bg-surface border border-rule-2 rounded text-[length:calc(12px*var(--ts))] text-ink" />}
                <div className="ml-auto flex gap-2">
                  <button onClick={() => setEditing(false)} className="h-9 px-3 rounded border border-rule-2 text-[length:calc(13px*var(--ts))] text-ink-2 hover:text-ink">{lang === 'ko' ? '취소' : 'Cancel'}</button>
                  <button onClick={saveEdit} disabled={saving} className="h-9 px-4 rounded bg-accent text-white text-[length:calc(13px*var(--ts))] font-semibold hover:bg-accent-hover disabled:opacity-60 inline-flex items-center gap-1.5">{saving && <Loader2 size={13} className="animate-spin" />}{lang === 'ko' ? '저장' : 'Save'}</button>
                </div>
              </div>
            </section>
          )}

          {(() => {
            const L = lang as 'en' | 'ko'
            const body: Record<string, { title: string; meta?: string; add?: { label: string; href?: string }; content: React.ReactNode }> = {
              behavior: {
                title: lang === 'ko' ? '행동 기록' : 'Behavior',
                meta: facts ? `${facts.behavior30} ${lang === 'ko' ? '건 · 30일' : facts.behavior30 === 1 ? 'log in 30 days' : 'logs in 30 days'}` : '',
                add: { label: lang === 'ko' ? '기록 추가' : 'Add entry' },
                content: <>
                  <div className="mb-4"><BehaviorLadderPanel mode="teacher" studentId={student.id} /></div>
                  <BehaviorTracker studentId={student.id} studentName={student.english_name} onCount={report('behavior')} addSignal={addSig.behavior} />
                </>,
              },
              grades: {
                title: lang === 'ko' ? '성적' : 'Grades',
                meta: activeSemester ? (lang === 'ko' ? activeSemester.name_ko || activeSemester.name : activeSemester.name) : '',
                content: <>
                  <GradesAtAGlance student={student} semesterId={activeSemester?.id || null} lang={lang} />
                  <AcademicHistoryTab studentId={student.id} lang={L} onCount={report('grades')} />
                </>,
              },
              reading: {
                title: lang === 'ko' ? '읽기' : 'Reading',
                meta: facts?.readingDate ? `${lang === 'ko' ? '최근' : 'last test'} ${fmtDate(facts.readingDate)}` : '',
                add: { label: lang === 'ko' ? '러닝 레코드 추가' : 'New running record' },
                content: <>
                  <ReadingTrend student={student} lang={lang} />
                  <PhonicsSummary student={student} lang={L} onCount={report('phonics')} />
                  <ReadingTabInModal studentId={student.id} studentName={student.english_name} lang={L} onCount={report('reading')} addSignal={addSig.reading} />
                </>,
              },
              attendance: {
                title: lang === 'ko' ? '출석' : 'Attendance',
                meta: facts?.attendanceRate != null ? `${facts.attendanceRate}% · ${facts.absences} ${lang === 'ko' ? '결석' : 'absent'} · ${facts.tardies} ${lang === 'ko' ? '지각' : 'tardy'}` : '',
                content: <AttendanceTabInModal studentId={student.id} studentName={student.english_name} lang={L} onCount={report('attendance')} />,
              },
              standards: {
                title: lang === 'ko' ? '기준 숙달' : 'Standards',
                content: <StandardsMasteryTab studentId={student.id} lang={L} onCount={report('standards')} />,
              },
              leveltests: {
                title: lang === 'ko' ? '레벨 테스트' : 'Level tests',
                content: <LevelTestHistory studentId={student.id} lang={lang} onCount={report('leveltests')} />,
              },
              support: {
                title: lang === 'ko' ? 'WIDA · 스캐폴드' : 'WIDA and scaffolds',
                meta: lang === 'ko' ? 'WIDA 수준 · 스캐폴드' : 'WIDA levels · scaffolds',
                add: { label: lang === 'ko' ? 'WIDA 수준 정하기' : 'Set WIDA levels', href: `/wida?student=${student.id}&assess=1` },
                content: <div className="space-y-8">
                  <WidaSupport studentId={student.id} studentName={student.english_name} grade={student.grade} summary onCount={report('wida')} />
                  <WIDAPerformanceInsight studentId={student.id} lang={lang} />
                </div>,
              },
              goals: {
                title: lang === 'ko' ? '목표' : 'Goals',
                add: { label: lang === 'ko' ? '목표 추가' : 'Add goal' },
                content: <GoalsTab studentId={student.id} studentName={student.english_name} onCount={report('goals')} addSignal={addSig.goals} />,
              },
              groups: {
                title: lang === 'ko' ? '그룹' : 'Groups',
                content: <StudentGroupsTab studentId={student.id} studentName={student.english_name} onCount={report('groups')} />,
              },
              notes: {
                title: lang === 'ko' ? '메모와 이력' : 'Notes and history',
                add: { label: lang === 'ko' ? '메모 쓰기' : 'Add a note' },
                content: <div className="space-y-8">
                  <AboutTab studentId={student.id} lang={L} onCount={report('notes')} addSignal={addSig.notes} />
                  <ClassTransferHistory studentId={student.id} onCount={report('transfers')} />
                </div>,
              },
            }
            // Folded lines sit together as one short list; an open section
            // keeps the full gap above and below it.
            const kinds = SECTION_IDS.map(id => isOpen(id) ? 'open' : stateOf(id) === 'data' ? 'closed' : 'quiet')
            const gapAbove = (i: number) => {
              if (i === 0) return ''
              const prev = kinds[i - 1], cur = kinds[i]
              if (prev === 'open' || cur === 'open') return 'mt-10'
              if (cur === 'quiet') return prev === 'quiet' ? '' : 'mt-2'
              return 'mt-6'
            }
            return SECTION_IDS.map((id, i) => {
              const b = body[id]
              return (
                <Section key={id} id={id} title={b.title} meta={b.meta} state={stateOf(id)} open={isOpen(id)} gap={gapAbove(i)} lang={lang}
                  onToggle={() => toggle(id)} add={b.add ? { label: b.add.label, href: b.add.href, onAdd: () => startAdd(id) } : undefined}>
                  {b.content}
                </Section>
              )
            })
          })()}
        </div>
      </div>
    </div>
  )
}

// A section's heading is the button that folds it. With records: the full
// heading and its facts on the right. Empty (or still loading) and folded:
// one quiet line, "Goals · none yet · + Add goal".
function Section({ id, title, meta, state, open, gap, lang, onToggle, add, children }: {
  id: string; title: string; meta?: string; state: SectionState; open: boolean; gap: string; lang: string
  onToggle: () => void; add?: { label: string; href?: string; onAdd: () => void }; children: React.ReactNode
}) {
  const ko = lang === 'ko'
  const quiet = state !== 'data' && !open
  const btn = { type: 'button' as const, onClick: onToggle, 'aria-expanded': open, 'aria-controls': `sec-${id}-body`, title: open ? (ko ? '이 부분 접기' : 'Fold this section') : (ko ? '이 부분 펼치기' : 'Open this section') }
  const chevron = (size: number) => <ChevronRight size={size} aria-hidden className={`shrink-0 text-ink-3 group-hover:text-ink-2 transition-transform ${open ? 'rotate-90' : ''}`} />
  return (
    <section id={`sec-${id}`} className={`scroll-mt-[140px] ${gap}`}>
      {quiet ? (
        <div className="flex flex-wrap items-center gap-x-2 border-b border-rule">
          <h2 className="font-display text-[length:calc(18px*var(--ts))] leading-none">
            <button {...btn} className="group inline-flex items-center gap-1.5 min-h-[36px] max-sm:min-h-[44px] text-ink-2 hover:text-ink">{chevron(14)}{title}</button>
          </h2>
          <span className="text-[length:calc(12.5px*var(--ts))] text-ink-3">{state === 'unknown' ? <Loader2 size={12} className="animate-spin" aria-label={ko ? '불러오는 중' : 'Loading'} /> : (ko ? '· 아직 없음' : '· none yet')}</span>
          {state === 'empty' && add && (add.href
            ? <Link href={add.href} className="inline-flex items-center gap-1 min-h-[36px] max-sm:min-h-[44px] text-[length:calc(12.5px*var(--ts))] font-medium text-accent hover:underline underline-offset-2"><span aria-hidden className="text-ink-3 mr-1 no-underline">·</span>{add.label} →</Link>
            : <button type="button" onClick={add.onAdd} className="inline-flex items-center gap-1 min-h-[36px] max-sm:min-h-[44px] text-[length:calc(12.5px*var(--ts))] font-medium text-accent hover:underline underline-offset-2"><span aria-hidden className="text-ink-3 mr-1">·</span><Plus size={12} aria-hidden />{add.label}</button>)}
        </div>
      ) : (
        <div className={`flex items-baseline justify-between gap-3 border-b border-rule-2 pb-2 ${open ? 'mb-4' : ''}`}>
          <h2 className="font-display text-[length:calc(24px*var(--ts))] leading-none text-ink">
            <button {...btn} className="group inline-flex items-center gap-1.5 text-ink">{chevron(16)}{title}</button>
          </h2>
          {meta && <span className="eyebrow text-right">{meta}</span>}
        </div>
      )}
      <div id={`sec-${id}-body`} hidden={!open}>{children}</div>
    </section>
  )
}

// Every level test the student has sat, newest first. Placement is what the
// meeting decided; the composite is what the numbers suggested.
function LevelTestHistory({ studentId, lang, onCount }: { studentId: string; lang: string; onCount?: (n: number) => void }) {
  const [rows, setRows] = useState<any[] | null>(null)
  useEffect(() => { if (rows) onCount?.(rows.length) }, [rows]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    ;(async () => {
      const [sc, pl] = await Promise.all([
        supabase.from('level_test_scores').select('level_test_id, previous_class, composite_index, composite_band, entered_at, level_tests ( name, academic_year, semester, grade )').eq('student_id', studentId),
        supabase.from('level_test_placements').select('level_test_id, auto_placement, final_placement, is_overridden, override_reason').eq('student_id', studentId),
      ])
      const byTest: Record<string, any> = {}
      ;(sc.data || []).forEach((s: any) => { byTest[s.level_test_id] = { ...s } })
      ;(pl.data || []).forEach((p: any) => { byTest[p.level_test_id] = { ...(byTest[p.level_test_id] || { level_test_id: p.level_test_id }), ...p } })
      setRows(Object.values(byTest).sort((a: any, b: any) => (b.level_tests?.academic_year || '').localeCompare(a.level_tests?.academic_year || '') || (b.level_tests?.semester || '').localeCompare(a.level_tests?.semester || '')))
    })()
  }, [studentId])
  if (!rows) return <Loader2 size={16} className="animate-spin text-ink-3" />
  if (rows.length === 0) return <p className="text-[length:calc(13px*var(--ts))] text-ink-3">{lang === 'ko' ? '레벨 테스트 기록이 없습니다.' : 'No level tests on record.'}</p>
  return (
    <table className="w-full text-[length:calc(13px*var(--ts))] tabular-nums">
      <thead><tr className="border-b border-rule-2"><th className="text-left py-1.5 eyebrow font-semibold">{lang === 'ko' ? '시험' : 'Test'}</th><th className="text-left py-1.5 eyebrow font-semibold">{lang === 'ko' ? '이전 반' : 'From'}</th><th className="text-right py-1.5 eyebrow font-semibold">{lang === 'ko' ? '종합' : 'Composite'}</th><th className="text-left py-1.5 pl-4 eyebrow font-semibold">{lang === 'ko' ? '배치' : 'Placed'}</th></tr></thead>
      <tbody className="divide-y divide-rule">
        {rows.map((r: any) => (
          <tr key={r.level_test_id}>
            <td className="py-2 text-ink">{r.level_tests?.name || '—'}<span className="text-ink-3 ml-2 text-[length:calc(11.5px*var(--ts))]">G{r.level_tests?.grade}</span></td>
            <td className="py-2 text-ink-2">{r.previous_class || '—'}</td>
            <td className="py-2 text-right text-ink-2">{r.composite_index != null ? Math.round(Number(r.composite_index) * 100) : '—'}{r.composite_band ? <span className="text-ink-3 ml-1 text-[length:calc(11.5px*var(--ts))]">{r.composite_band}</span> : null}</td>
            <td className="py-2 pl-4"><span className="font-semibold text-ink">{r.final_placement || '—'}</span>{r.is_overridden && <span className="text-[length:calc(11.5px*var(--ts))] text-warn ml-2" title={r.override_reason || ''}>{lang === 'ko' ? '교사 판단' : 'teacher decision'}{r.auto_placement ? ` · ${lang === 'ko' ? '제안' : 'suggested'} ${r.auto_placement}` : ''}</span>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

// ── Reading speed over time, against the class target ─────────────
function ReadingTrend({ student, lang }: { student: Student; lang: string }) {
  const [points, setPoints] = useState<{ x: string; y: number; label?: string; note?: string; tone?: 'good' | 'warn' | 'bad' }[] | null>(null)
  const [band, setBand] = useState<{ low: number; high: number; label: string } | undefined>()
  useEffect(() => {
    ;(async () => {
      const [rd, cb, lt] = await Promise.all([
        supabase.from('reading_assessments').select('date, cwpm, accuracy_rate, reading_level, passage_title').eq('student_id', student.id).order('date', { ascending: true }),
        supabase.from('class_benchmarks').select('cwpm_mid, cwpm_end').eq('english_class', student.english_class).eq('grade', student.grade).limit(1).maybeSingle(),
        loadLevelTestReadingRecords(student.id),
      ])
      const all = mergeReadingRecords(rd.data || [], lt).reverse()
      setPoints(all.filter((r: any) => r.cwpm != null).map((r: any) => ({
        x: r.date, y: r.cwpm, label: r.is_level_test ? (r.passage_title || 'Level test') : (r.reading_level || undefined),
        note: r.accuracy_rate != null ? `${Number(r.accuracy_rate).toFixed(0)}% ${lang === 'ko' ? '정확도' : 'accuracy'}` : undefined,
        tone: r.accuracy_rate == null ? undefined : r.accuracy_rate >= 96 ? 'good' : r.accuracy_rate >= 90 ? 'warn' : 'bad',
      })))
      const b: any = (cb as any).data
      if (b && b.cwpm_mid != null && b.cwpm_end != null) setBand({ low: Number(b.cwpm_mid), high: Number(b.cwpm_end), label: `${student.english_class} ${lang === 'ko' ? '목표' : 'target'} ${b.cwpm_mid}–${b.cwpm_end}` })
      else { const f = CWPM_BENCHMARKS[student.grade]; if (f) setBand({ low: f.approaching, high: f.proficient, label: `${lang === 'ko' ? `${student.grade}학년 기준` : `Grade ${student.grade} benchmark`} ${f.approaching}–${f.proficient}` }) }
    })()
  }, [student.id, student.english_class, student.grade, lang])
  if (!points) return null
  if (points.length === 0) return null
  return (
    <div className="mb-6">
      <LineChart points={points} band={band} height={200} unit="" />
      <p className="text-[length:calc(11.5px*var(--ts))] text-ink-3 mt-1">{lang === 'ko' ? '점 색은 정확도: 초록 96%+, 노랑 90–95%, 빨강 그 이하.' : 'Dot color is accuracy: green 96%+, amber 90–95%, red below.'}</p>
    </div>
  )
}

// ── Domain tiles and student-vs-class bars for the active semester ──
function GradesAtAGlance({ student, semesterId, lang }: { student: Student; semesterId: string | null; lang: string }) {
  const [data, setData] = useState<{ domain: string; mine: number | null; cls: number | null; series: number[] }[] | null>(null)
  useEffect(() => {
    if (!semesterId) { setData([]); return }
    ;(async () => {
      const { data: assessments } = await supabase.from('assessments').select('id, domain, type, max_score, date, created_at, mixed, domain_split').eq('semester_id', semesterId).eq('english_class', student.english_class).eq('grade', student.grade)
      const list = (assessments || []) as any[]
      if (list.length === 0) { setData([]); return }
      const { data: grades } = await supabase.from('grades').select('student_id, assessment_id, score, is_exempt, is_absent, domain_scores').in('assessment_id', list.map(a => a.id)).not('score', 'is', null)
      const g = (grades || []) as any[]
      const weightTable = await loadAssessmentWeights()
      const byA: Record<string, any> = Object.fromEntries(list.map(a => [a.id, a]))
      const toItems = (domain: string, rows: any[]) => rows.flatMap(r => itemsForDomain(domain, [byA[r.assessment_id]], () => r))
      const out = DOMAINS.map(domain => {
        const ids = new Set(list.filter(a => touchesDomain(a, domain)).map(a => a.id))
        const mineRows = g.filter(r => r.student_id === student.id && ids.has(r.assessment_id))
        const allRows = g.filter(r => ids.has(r.assessment_id))
        const ordered = [...mineRows].sort((x, y) => ((byA[x.assessment_id].date || '') + byA[x.assessment_id].created_at).localeCompare((byA[y.assessment_id].date || '') + byA[y.assessment_id].created_at))
        const mineItems = toItems(domain, mineRows), allItems = toItems(domain, allRows)
        return {
          domain,
          mine: mineItems.length ? calculateWeightedAverage(mineItems as any, student.grade, null, student.english_class, weightTable) : null,
          cls: allItems.length ? calculateWeightedAverage(allItems as any, student.grade, null, student.english_class, weightTable) : null,
          series: ordered.flatMap(r => itemsForDomain(domain, [byA[r.assessment_id]], () => r)).map(it => (it.score / it.maxScore) * 100),
        }
      })
      setData(out)
    })()
  }, [student.id, student.english_class, student.grade, semesterId])
  if (!data || data.every(d => d.mine == null)) return null
  const label = (d: string) => (DOMAIN_LABELS as any)[d]?.[lang === 'ko' ? 'ko' : 'en'] || domainLabel(d)
  return (
    <div className="mb-6 space-y-5">
      <div className="grid grid-cols-2 md:grid-cols-5 border border-rule-2 rounded-md overflow-hidden">
        {data.map(d => {
          const drop = d.series.length >= 3 ? ((d.series[d.series.length - 3] + d.series[d.series.length - 2]) / 2) - d.series[d.series.length - 1] : 0
          const tone = d.mine != null && d.mine < 70 ? 'bad' : drop >= 15 ? 'warn' : undefined
          return (
            <div key={d.domain} className="px-3 py-2.5 border-r border-rule last:border-r-0 min-w-0">
              <p className="eyebrow truncate">{label(d.domain)}</p>
              <p className={`font-display text-[length:calc(24px*var(--ts))] leading-none mt-1 tabular-nums ${tone === 'bad' ? 'text-bad' : tone === 'warn' ? 'text-warn' : 'text-ink'}`}>{d.mine != null ? Math.round(d.mine) : '—'}</p>
              <div className="mt-1.5"><Sparkline values={d.series} tone={tone} width={110} height={22} /></div>
              <p className="text-[length:calc(11.5px*var(--ts))] text-ink-3 mt-0.5">{d.series.length} {lang === 'ko' ? '개 평가' : d.series.length === 1 ? 'assessment' : 'assessments'}{drop >= 15 ? ` · ${lang === 'ko' ? '최근 하락' : 'recent drop'}` : ''}</p>
            </div>
          )
        })}
      </div>
      <Bars rows={data.filter(d => d.mine != null).map(d => ({ label: label(d.domain), a: d.mine, b: d.cls, tone: d.mine != null && d.mine < 70 ? 'bad' as const : undefined }))} aLabel={student.english_name} bLabel={`${student.english_class} ${lang === 'ko' ? '평균' : 'average'}`} />
    </div>
  )
}
