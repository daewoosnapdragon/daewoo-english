'use client'

import Stamp from '@/components/brand/Stamp'
import DrawnCheck from '@/components/brand/DrawnCheck'
import Loading from '@/components/brand/Loading'
import { logActivity } from '@/lib/activity'
import { itemsForDomain } from '@/lib/domainSplit'
import { syncSemesterGrades } from '@/lib/semesterGrades'

import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { useApp } from '@/lib/context'
import { useUnsaved } from '@/lib/unsaved'
import { useViewLog } from '@/lib/useViewLog'
import { useStudents } from '@/hooks/useData'
import { supabase } from '@/lib/supabase'
import { withoutAwayDays } from '@/lib/calendarDays'
import { ENGLISH_CLASSES, ALL_ENGLISH_CLASSES, PLACED_ENGLISH_CLASSES, KOREAN_CLASSES, GRADES, EnglishClass, Grade } from '@/types'
import { classToColor, classToTextColor, calculateWeightedAverage as calcWeightedAvg, levelTestToReadingRecord, percentToLetter, getKSTDateString } from '@/lib/utils'
import { currentReportDocument, REPORT_DOCUMENT_LABEL, type ReportDocument } from '@/lib/reportDocument'
import { progressSizeFor, packSheets, sheetSummary, HALF_COMMENT_MAX, type ProgressSize } from '@/lib/progressReport'
import { loadAssessmentWeights } from '@/lib/assessmentWeights'
import { resolveStudentTeacher } from '@/lib/classTeacher'
import { loadTeachers } from '@/lib/classTeacherData'
import { commentChecks } from '@/lib/commentChecks'
import { keepBeforePutBack } from '@/lib/commentHistory'
import CommentHistory, { EarlierVersionsButton } from '@/components/reports/CommentHistory'
import { letterRows, assessmentsUpTo, midtermAsOf, MIDTERM_MIN_PAPERS, noticings as buildNoticings, nextWithoutComment, rubricPieces, type LetterRow, type RubricPiece } from '@/lib/factSheet'
import { codesFromAssessments } from '@/lib/taughtSkills'
import { loadClassNa, loadGradeClassNa, saveClassNa, carryOverCandidates, assessmentCounts } from '@/lib/classNa'
import { snapshotRows, saveProgressSnapshot, loadProgressSnapshot, SNAPSHOT_DOMAINS, type SnapshotRow } from '@/lib/progressSnapshot'
import { plainName } from '@/components/curriculum/standards-plain'
import { WIDA_LEVELS } from '@/lib/wida'
import FactSheet, { type FactSheetFacts } from '@/components/reports/FactSheet'
import PriorComments, { type PriorComment } from '@/components/reports/PriorComments'
import CommentBuilder from '@/components/reports/CommentBuilder'
import { goesByFrom, PRONOUNS, type Pronoun } from '@/lib/phrases'
import { Loader2, Printer, ChevronLeft, ChevronRight, ChevronDown, BarChart3, CheckCircle2, Circle, AlertTriangle, FileDown, Save, Lock, Star, Pencil, Check, X } from 'lucide-react'
import Overlay from '@/components/ui/Overlay'
import { notSavedMessage, retryLabel } from '@/lib/saveReport'
import { chipRow } from '@/components/ui/Controls'
import { partNeedsUpdate } from '@/lib/dbUpdate'

type LangKey = 'en' | 'ko'

const DOMAINS = ['reading', 'phonics', 'writing', 'speaking', 'language'] as const
type Domain = typeof DOMAINS[number]
const DOMAIN_SHORT: Record<string, string> = {
  reading: 'Reading', phonics: 'Phonics', writing: 'Writing', speaking: 'Speaking & Listening', language: 'Language Standards',
}
const DOMAIN_LONG: Record<string, string> = {
  reading: 'Reading', phonics: 'Phonics & Foundational Skills', writing: 'Writing', speaking: 'Speaking & Listening', language: 'Language Standards',
}
const DOMAIN_PRINT: Record<string, string> = {
  reading: 'Reading', phonics: 'Phonics', writing: 'Writing', speaking: 'Speaking & Listening', language: 'Language Standards',
}

const SCALE_DISPLAY = [
  { letter: 'A+', range: '97-100%' }, { letter: 'A', range: '93-96%' }, { letter: 'A-', range: '90-92%' },
  { letter: 'B+', range: '87-89%' }, { letter: 'B', range: '83-86%' }, { letter: 'B-', range: '80-82%' },
  { letter: 'C+', range: '77-79%' }, { letter: 'C', range: '73-76%' }, { letter: 'C-', range: '70-72%' },
  { letter: 'D+', range: '67-69%' }, { letter: 'D', range: '63-66%' }, { letter: 'D-', range: '60-62%' },
  { letter: 'E', range: '0-59%' },
]

const REPORT_CLASS_DOT: Record<string, string> = { Lily: 'bg-level-lily', Camellia: 'bg-level-camellia', Daisy: 'bg-level-daisy', Sunflower: 'bg-level-sunflower', Marigold: 'bg-level-marigold', Snapdragon: 'bg-level-snapdragon' }

// One letter scale for the whole app (see percentToLetter).
function getLetterGrade(score: number): string { return percentToLetter(score) }

// ─── Staff names on the reports ───────────────────────────────────
// The principal and team manager are typed in Settings (school_settings) and
// read fresh for every report build, so a change there shows on the next
// report opened or printed. A blank setting falls back to the long-standing
// default so a report never prints an empty cell.
// The Korean principal name, when given, follows the English one in the same
// muted style the student's Korean name has.
type ReportStaff = { principalName: string; principalNameKo: string; teamManager: string }
const REPORT_STAFF_DEFAULT: ReportStaff = { principalName: 'Kwak Cheol Ok', principalNameKo: '', teamManager: 'Victoria Park' }
async function loadReportStaff(): Promise<ReportStaff> {
  try {
    const { data } = await supabase.from('school_settings').select('principal_name, principal_name_ko, team_manager').limit(1).single()
    return {
      principalName: String(data?.principal_name || '').trim() || REPORT_STAFF_DEFAULT.principalName,
      principalNameKo: String(data?.principal_name_ko || '').trim(),
      teamManager: String(data?.team_manager || '').trim() || REPORT_STAFF_DEFAULT.teamManager,
    }
  } catch {
    return REPORT_STAFF_DEFAULT
  }
}
const principalHtml = (d: any) => `${prEsc(d.principalName || REPORT_STAFF_DEFAULT.principalName)}${d.principalNameKo ? ` <span style="font-weight:500;color:#94a3b8">${prEsc(d.principalNameKo)}</span>` : ''}`

// ─── Comment rows ────────────────────────────────────────────────
async function loadReportComment(studentId: string, semesterId: string, reportType: ReportDocument): Promise<{ row: any }> {
  const { data } = await supabase.from('comments').select('text, is_skipped, hide_comparison').eq('student_id', studentId).eq('semester_id', semesterId).eq('report_type', reportType).limit(1).single()
  return { row: data }
}
async function loadClassComments(semesterId: string, reportType: ReportDocument, studentIds: string[]): Promise<{ rows: any[] }> {
  const { data } = await supabase.from('comments').select('student_id, text, is_skipped').eq('semester_id', semesterId).eq('report_type', reportType).in('student_id', studentIds)
  return { rows: (data as any[]) || [] }
}

function letterColor(l: string): string {
  if (l.startsWith('A')) return '#16a34a'; if (l.startsWith('B')) return '#2563eb'
  if (l.startsWith('C')) return '#d97706'; if (l.startsWith('D')) return '#dc2626'; return '#dc2626'
}

function tileBgClass(v: number): string {
  if (v >= 90) return 'bg-good-soft border-good/30'
  if (v >= 80) return 'bg-info-soft border-info/30'
  if (v >= 70) return 'bg-warn-soft border-warn/30'
  return 'bg-bad-soft border-bad/30'
}
function tileBgPrint(v: number): { bg: string; border: string } {
  if (v >= 90) return { bg: '#f0fdf4', border: '#bbf7d0' }
  if (v >= 80) return { bg: '#eff6ff', border: '#bfdbfe' }
  if (v >= 70) return { bg: '#fffbeb', border: '#fde68a' }
  return { bg: '#fef2f2', border: '#fecaca' }
}

// Radar / growth palette — Student vs Class made deliberately high-contrast
const RADAR_STUDENT = '#1e3a8a'   // bold navy
const RADAR_CLASS = '#f59e0b'     // amber

// Growth vs previous semester — returns null when no comparison is possible
function growthDelta(curr: number | null | undefined, prev: number | null | undefined):
  { arrow: string; val: string; color: string } | null {
  if (curr == null || prev == null) return null
  const diff = curr - prev
  if (Math.abs(diff) < 0.05) return { arrow: '±', val: '0', color: '#94a3b8' }
  const up = diff > 0
  return { arrow: up ? '▲' : '▼', val: Math.abs(diff).toFixed(1), color: up ? '#16a34a' : '#dc2626' }
}

interface ReportData {
  student: any
  domainGrades: Record<string, number | null>
  domainNa: Record<string, boolean>
  domainStudentNa: Record<string, boolean>
  domainClassNa: Record<string, boolean>
  overallGrade: number | null
  overallLetter: string
  classAverages: Record<string, number | null>
  classOverall: number | null
  prevDomainGrades: Record<string, number | null> | null
  prevOverall: number | null
  prevSemesterName: string | null
  comment: string
  teacherName: string
  teacherPhotoUrl: string | null
  principalName: string
  principalNameKo: string
  teamManager: string
  semesterName: string
  latestReading: any | null
  semesterGrade: number | null
  semesterClass: string | null
  behaviorCount: number
  behaviorLogs: any[]
  behaviorGrade: string | null
  totalAtt: number
  attCounts: { present: number; absent: number; tardy: number }
  scaffolds: any[]
  goals: any[]
  reviewerNote: string | null
  reviewerNoteAck: boolean
  reviewerNoteByName: string | null
  // Fact sheet beside the comment box (screen only)
  factRows: LetterRow[]
  sinceMidLabel: string | null
  sinceLastLabel: string | null
  sinceMidNote: string | null
  facts: FactSheetFacts
  noticings: string[]
  rubrics: RubricPiece[]
  quotes: PriorComment[]
  /** CCSS codes tagged on the class's assessments this semester, for the builder's taught-first ordering. */
  assessedCodes: string[]
}

// ─── Main Component ─────────────────────────────────────────────────

export default function ReportsView() {
  // `allSemesters` feeds the reports themselves (growth is measured against the
  // preceding semester, which everyone must be able to see on a report card).
  // `semesters` is only what this account may *select*.
  const { t, language, currentTeacher, activeSemester, semesters: allSemesters, visibleSemesters: semesters, canSwitchSemester } = useApp()
  const lang = language as LangKey
  const [mode, setMode] = useState<'individual' | 'progress' | 'class' | 'review' | 'comments' | 'print'>('individual')
  const [selectedGrade, setSelectedGrade] = useState<Grade>(4)
  const [selectedClass, setSelectedClass] = useState<EnglishClass>(
    (currentTeacher?.role === 'teacher' ? currentTeacher.english_class : 'Snapdragon') as EnglishClass
  )
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null)
  const [selectedSemesterId, setSelectedSemesterId] = useState<string | null>(null)
  // A different grade or class is a different roster: the open student no longer belongs to it.
  useEffect(() => { setSelectedStudentId(null) }, [selectedGrade, selectedClass])

  const isTeacher = currentTeacher?.role === 'teacher'
  const isAdmin = currentTeacher?.role === 'admin' || !!currentTeacher?.is_head_teacher
  // Any teacher can switch to any class to read another class's report cards and leave feedback.
  const availableClasses = ALL_ENGLISH_CLASSES
  // You "own" your own class — only then (or as admin) can you edit its comments/grades.
  const isOwnClass = isTeacher && currentTeacher?.english_class === selectedClass
  const canEdit = isAdmin || isOwnClass
  const { students, loading: loadingStudents } = useStudents({ grade: selectedGrade, english_class: selectedClass })
  const selectedSemester = allSemesters.find((s: any) => s.id === selectedSemesterId)

  // Follow the active semester. Accounts that cannot switch are pulled back to
  // it whenever an admin changes which semester is active.
  useEffect(() => {
    if (semesters.length === 0) return
    const fallback = activeSemester?.id || semesters[0].id
    setSelectedSemesterId(prev => {
      if (!prev) return fallback
      if (!canSwitchSemester && prev !== fallback) return fallback
      return semesters.some((s: any) => s.id === prev) ? prev : fallback
    })
  }, [semesters, activeSemester, canSwitchSemester])

  // Open on the document teachers are writing now: the progress report until
  // three weeks after the midterm cutoff, the report card after that. Only
  // the first landing is decided here; after that the tabs are the teacher's.
  const currentDoc: ReportDocument = currentReportDocument(selectedSemester, getKSTDateString())
  const modeInit = useRef(false)
  useEffect(() => {
    if (modeInit.current || !selectedSemester) return
    modeInit.current = true
    if (currentDoc === 'progress_report') setMode('progress')
  }, [selectedSemester, currentDoc])

  // "Class Overview" is a selectable dropdown entry (not a student). Treat an empty
  // selection as overview too, so landing on a mode shows the overview by default.
  const isOverview = !selectedStudentId || selectedStudentId === '__overview__'
  // What is on screen, for the activity log.
  const MODE_EN: Record<typeof mode, string> = { individual: 'Report card', progress: 'Progress report', comments: 'Comments', class: 'Class summary', review: 'Review & approve', print: 'Print' }
  const viewing = (mode === 'individual' || mode === 'progress') ? (isOverview ? 'class overview' : students.find((s: any) => s.id === selectedStudentId)?.english_name || '') : ''
  useViewLog(selectedSemester ? `Reports · ${MODE_EN[mode]} · ${selectedClass} · Grade ${selectedGrade} · ${selectedSemester.name}${viewing ? ` · ${viewing}` : ''}` : null)
  const currentIdx = students.findIndex((s: any) => s.id === selectedStudentId)
  const prevStudent = () => { if (currentIdx > 0) setSelectedStudentId(students[currentIdx - 1].id) }
  const nextStudent = () => { if (currentIdx < students.length - 1) setSelectedStudentId(students[currentIdx + 1].id) }

  return (
    <div className="px-8 py-6 animate-fade-in">
      <div className="flex items-end justify-between gap-6 flex-wrap mb-4">
        <div>
          <h1 className="font-display text-[length:calc(34px*var(--ts))] leading-none text-ink">{t.reports.title}</h1>
          <p className="text-[length:calc(13.5px*var(--ts))] text-ink-2 mt-2">{selectedClass} · {lang === 'ko' ? `${selectedGrade}학년` : `Grade ${selectedGrade}`}{loadingStudents ? '' : ` · ${students.length} ${lang === 'ko' ? '명' : 'students'}`}{!canEdit ? ` · ${lang === 'ko' ? '읽기 전용' : 'read-only'}` : ''}</p>
        </div>
      </div>
      <div className="flex border-b border-rule-2 mb-4 overflow-x-auto">
        {([
          ['individual', lang === 'ko' ? '성적표' : 'Report card'], ['progress', lang === 'ko' ? '중간 보고서' : 'Progress report'], ['comments', lang === 'ko' ? '코멘트' : 'Comments'],
          ['class', lang === 'ko' ? '반 요약' : 'Class summary'], ['review', lang === 'ko' ? '검토 · 승인' : 'Review & approve'], ['print', lang === 'ko' ? '인쇄' : 'Print'],
        ] as const).map(([id, label]) => (
          <button key={id} onClick={() => setMode(id as any)} className={`relative px-4 h-10 text-[length:calc(13.5px*var(--ts))] font-medium whitespace-nowrap ${mode === id ? 'text-ink' : 'text-ink-2 hover:text-ink hover:bg-paper-2'}`}>
            {label}{mode === id && <span className="absolute left-4 right-4 bottom-0 h-[2px] bg-accent" />}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-3 flex-wrap mb-6">
        {semesters.length > 0 && (canSwitchSemester ? (
          <select value={selectedSemesterId || ''} onChange={(e: any) => setSelectedSemesterId(e.target.value)} className="h-7 px-2 bg-surface border border-rule-2 rounded text-[length:calc(12.5px*var(--ts))] text-ink">
            {semesters.map((sem: any) => <option key={sem.id} value={sem.id}>{sem.name}</option>)}
          </select>
        ) : (
          <span title="The active semester is set by an admin" className="text-[length:calc(13px*var(--ts))] font-semibold text-ink">{(semesters.find((s: any) => s.id === selectedSemesterId) || semesters[0]).name}</span>
        ))}
        <span className="w-px h-6 bg-rule max-sm:hidden" />
        <div className={chipRow}>{GRADES.map((g: any) => <button key={g} onClick={() => setSelectedGrade(g)} className={`px-2.5 h-7 rounded-full border text-[length:calc(12px*var(--ts))] font-medium ${selectedGrade === g ? 'bg-ink text-paper border-ink' : 'bg-surface text-ink-2 border-rule-2 hover:border-ink-3'}`}>{lang === 'ko' ? `${g}학년` : `Grade ${g}`}</button>)}</div>
        <span className="w-px h-6 bg-rule max-sm:hidden" />
        <div className={chipRow}>{availableClasses.map((cls: any) => <button key={cls} onClick={() => setSelectedClass(cls)} className={`inline-flex items-center gap-1.5 px-2.5 h-7 rounded-full border text-[length:calc(12px*var(--ts))] font-medium ${selectedClass === cls ? 'bg-ink text-paper border-ink' : 'bg-surface text-ink-2 border-rule-2 hover:border-ink-3'}`}><span className={`w-2 h-2 rounded-full ${REPORT_CLASS_DOT[cls] || 'bg-ink-3'}`} />{cls}</button>)}</div>
        {!canEdit && <span className="inline-flex items-center gap-1 text-[length:calc(11.5px*var(--ts))] text-warn" title="You can review and leave feedback, but only the class's teacher or an admin can edit"><Lock size={12} /> {lang === 'ko' ? '읽기 전용' : 'Read-only'}</span>}
        {(mode === 'individual' || mode === 'progress') && (
          <div className="flex items-center gap-1 ml-auto">
            <select value={selectedStudentId || '__overview__'} onChange={(e: any) => setSelectedStudentId(e.target.value)} className="h-7 px-2 bg-surface border border-rule-2 rounded text-[length:calc(12.5px*var(--ts))] text-ink max-w-[260px]">
              <option value="__overview__">{lang === 'ko' ? '반 전체' : 'Class overview'}</option>
              <optgroup label={lang === 'ko' ? '학생' : 'Students'}>
                {students.map((s: any) => <option key={s.id} value={s.id}>{s.english_name} ({s.korean_name})</option>)}
              </optgroup>
            </select>
            {!isOverview && selectedStudentId && (<>
              <button onClick={prevStudent} disabled={currentIdx <= 0} className="w-7 h-7 rounded hover:bg-paper-2 flex items-center justify-center text-ink-2 disabled:opacity-30" aria-label="Previous student"><ChevronLeft size={16} /></button>
              <button onClick={nextStudent} disabled={currentIdx >= students.length - 1} className="w-7 h-7 rounded hover:bg-paper-2 flex items-center justify-center text-ink-2 disabled:opacity-30" aria-label="Next student"><ChevronRight size={16} /></button>
            </>)}
          </div>
        )}
      </div>
      {loadingStudents ? <Loading rows={5} /> : <div>
        {mode === 'individual' && !isOverview && selectedSemesterId && selectedSemester && (
          <IndividualReport key={selectedStudentId} studentId={selectedStudentId!} semesterId={selectedSemesterId} semester={selectedSemester} students={students} allSemesters={allSemesters} lang={lang} selectedClass={selectedClass} canEdit={canEdit} currentDoc={currentDoc} onGoToProgress={() => setMode('progress')} onSelectStudent={(id: string) => setSelectedStudentId(id)} />
        )}
        {mode === 'individual' && isOverview && selectedSemesterId && selectedSemester && (
          <ClassOverview students={students} semesterId={selectedSemesterId} semester={selectedSemester}
            selectedClass={selectedClass} selectedGrade={selectedGrade} reportType="report_card"
            allSemesters={allSemesters} isAdmin={isAdmin} canEdit={canEdit}
            onSelectStudent={(id: string) => setSelectedStudentId(id)} />
        )}
        {mode === 'individual' && isOverview && !selectedSemesterId && (
          <p className="py-10 text-center text-ink-3 text-[length:calc(13px*var(--ts))]">Select a semester to view the class overview.</p>
        )}
        {mode === 'progress' && !isOverview && selectedSemesterId && selectedSemester && (
          <ProgressReport key={`prog-${selectedStudentId}`} studentId={selectedStudentId!} semesterId={selectedSemesterId} semester={selectedSemester} students={students} allSemesters={allSemesters} lang={lang} selectedClass={selectedClass} canEdit={canEdit} />
        )}
        {mode === 'progress' && isOverview && selectedSemesterId && selectedSemester && (
          <ClassOverview students={students} semesterId={selectedSemesterId} semester={selectedSemester}
            selectedClass={selectedClass} selectedGrade={selectedGrade} canEdit={canEdit}
            onSelectStudent={(id: string) => setSelectedStudentId(id)} />
        )}
        {mode === 'progress' && isOverview && !selectedSemesterId && (
          <p className="py-10 text-center text-ink-3 text-[length:calc(13px*var(--ts))]">Select a semester to view the class overview.</p>
        )}
        {mode === 'class' && selectedSemesterId && selectedSemester && (
          <ClassSummary students={students} semesterId={selectedSemesterId} semester={selectedSemester} lang={lang} selectedClass={selectedClass} selectedGrade={selectedGrade} />
        )}
        {mode === 'review' && selectedSemesterId && (
          <ReviewApproval students={students} semesterId={selectedSemesterId} selectedClass={selectedClass} selectedGrade={selectedGrade} isOwnClass={isOwnClass} />
        )}
        {mode === 'comments' && selectedSemesterId && (
          <BulkComments students={students} semesterId={selectedSemesterId} selectedClass={selectedClass} selectedGrade={selectedGrade} canEdit={canEdit} initialType={currentDoc} lang={lang} />
        )}
        {mode === 'comments' && !selectedSemesterId && (
          <p className="py-10 text-center text-ink-3 text-[length:calc(13px*var(--ts))]">Select a semester to write comments.</p>
        )}
        {mode === 'print' && selectedSemesterId && (
          <PrintCenter students={students} semesterId={selectedSemesterId} selectedClass={selectedClass}
            selectedGrade={selectedGrade} isAdmin={isAdmin} allSemesters={allSemesters} />
        )}
        {mode === 'print' && !selectedSemesterId && (
          <p className="py-10 text-center text-ink-3 text-[length:calc(13px*var(--ts))]">Select a semester to print report cards.</p>
        )}
      </div>}
    </div>
  )
}

// ─── Info Cell ───────────────────────────────────────────────────────

function InfoCell({ label, value, bold = false }: { label: string; value: any; bold?: boolean }) {
  return (
    <div className="py-1.5 border-b border-[#DFE4EB]">
      <div className="text-[length:calc(11.5px*var(--ts))] text-[#94a3b8] font-semibold tracking-wide">{label}</div>
      <div className={`text-[length:calc(13px*var(--ts))] text-[#1e293b] mt-0.5 ${bold ? 'font-bold' : 'font-semibold'}`}>{value}</div>
    </div>
  )
}

// ─── Behavior Logs Panel (used in Student Reference) ─────────────────

const BEHAVIOR_TYPE_STYLE: Record<string, { label: string; bg: string; text: string }> = {
  positive: { label: 'Positive', bg: 'bg-good-soft border-good/30', text: 'text-good' },
  negative: { label: 'Negative', bg: 'bg-bad-soft border-bad/30', text: 'text-bad' },
  abc: { label: 'Negative', bg: 'bg-bad-soft border-bad/30', text: 'text-bad' },
  concern: { label: 'Concern', bg: 'bg-warn-soft border-warn/30', text: 'text-warn' },
  parent_contact: { label: 'Parent', bg: 'bg-info-soft border-info/30', text: 'text-info' },
  intervention: { label: 'Intervention', bg: 'bg-info-soft border-info/30', text: 'text-info' },
  note: { label: 'Note', bg: 'bg-paper-2 border-rule', text: 'text-ink-2' },
}

function BehaviorLogsPanel({ logs }: { logs: any[] }) {
  if (!logs || logs.length === 0) {
    return (
      <div className="bg-white rounded-lg border border-[#e2e8f0] p-3">
        <p className="text-[length:calc(12px*var(--ts))] text-[#94a3b8] font-semibold mb-1">Recent behavior logs</p>
        <p className="text-[length:calc(11.5px*var(--ts))] text-text-tertiary italic">No behavior logs yet.</p>
      </div>
    )
  }
  return (
    <div className="bg-white rounded-lg border border-[#e2e8f0] p-3">
      <p className="text-[length:calc(12px*var(--ts))] text-[#94a3b8] font-semibold mb-1.5">Recent behavior logs ({logs.length})</p>
      <div className="space-y-1 max-h-44 overflow-y-auto pr-1">
        {logs.map((log: any) => {
          const style = BEHAVIOR_TYPE_STYLE[log.type] || BEHAVIOR_TYPE_STYLE.note
          const dt = log.date ? new Date(log.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—'
          const summary = (log.note && log.note.trim()) || (log.behaviors && log.behaviors.length ? log.behaviors.join(', ') : '—')
          return (
            <div key={log.id} className={`flex items-start gap-2 px-2 py-1 rounded border ${style.bg}`}>
              <span className="text-[length:calc(11.5px*var(--ts))] text-text-tertiary font-semibold whitespace-nowrap mt-px w-10 flex-shrink-0">{dt}</span>
              <span className={`text-[length:calc(12px*var(--ts))] font-bold ${style.text} whitespace-nowrap mt-px w-16 flex-shrink-0`}>{style.label}</span>
              <span className="text-[length:calc(11.5px*var(--ts))] text-[#475569] leading-snug">{summary}</span>
              {log.is_flagged && <Star size={12} aria-label="Flagged" className="text-warn fill-current flex-shrink-0 mt-0.5" />}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ─── Individual Report Card ─────────────────────────────────────────

// ─── Radar Chart (Pentagon) ──────────────────────────────────────────

// Horizontal student-vs-class bars (screen version of comparisonBarsHtml)
function ComparisonBars({ domainGrades, domainNa, classAverages }: {
  domainGrades: Record<string, number | null>
  domainNa: Record<string, boolean>
  classAverages: Record<string, number | null>
}) {
  return (
    <div className="space-y-1.5">
      {DOMAINS.map(dom => {
        const na = !!domainNa[dom]
        const v = na ? null : domainGrades[dom]
        const cv = classAverages?.[dom]
        if (na || v == null) {
          return (
            <div key={dom} className="grid items-center gap-3" style={{ gridTemplateColumns: '120px 1fr' }}>
              <span className="text-[length:calc(11.5px*var(--ts))] font-semibold text-ink-2">{DOMAIN_SHORT[dom]}</span>
              <span className="text-[length:calc(11.5px*var(--ts))] text-ink-3 italic">{na ? 'N/A — not assessed' : 'No grade recorded'}</span>
            </div>
          )
        }
        const w = Math.max(2, Math.min(100, v))
        return (
          <div key={dom} className="grid items-center gap-3" style={{ gridTemplateColumns: '120px 1fr 44px 62px' }}>
            <span className="text-[length:calc(11.5px*var(--ts))] font-semibold text-ink-2">{DOMAIN_SHORT[dom]}</span>
            <div className="relative h-2 rounded-sm" style={{ background: 'var(--c-track)' }}>
              <div className="absolute left-0 top-0 bottom-0 rounded-sm" style={{ width: `${w}%`, background: 'var(--c-1)' }} />
              {cv != null && <div className="absolute w-px" style={{ left: `${Math.min(100, cv)}%`, top: -3, bottom: -3, background: 'rgb(var(--ink))' }} />}
            </div>
            <span className="text-[length:calc(12px*var(--ts))] font-semibold whitespace-nowrap text-right text-ink tabular-nums">{v.toFixed(1)}</span>
            <span className="text-[length:calc(11.5px*var(--ts))] whitespace-nowrap text-right text-ink-3 tabular-nums">{cv != null ? `avg ${cv.toFixed(1)}` : ''}</span>
          </div>
        )
      })}
    </div>
  )
}

function IndividualReport({ studentId, semesterId, semester, students, allSemesters, lang, selectedClass, canEdit = true, currentDoc = 'report_card', onGoToProgress, onSelectStudent }: {
  studentId: string; semesterId: string; semester: any; students: any[]; allSemesters: any[]; lang: LangKey; selectedClass: string; canEdit?: boolean
  /** Which document is being written now; when it is the progress report, the comment box says so. */
  currentDoc?: ReportDocument; onGoToProgress?: () => void
  /** Moves the page to another student (the Next button). */
  onSelectStudent?: (id: string) => void
}) {
  const { showToast, currentTeacher } = useApp()
  const [data, setData] = useState<ReportData | null>(null)
  const [loading, setLoading] = useState(true)
  const [comment, setComment] = useState('')
  const [commentSkipped, setCommentSkipped] = useState(false)
  const [hideComparison, setHideComparison] = useState(false)
  const [ackingNote, setAckingNote] = useState(false)
  // Autosave state and the class's other comments (for the written count, Next and the similarity check).
  const [saveState, setSaveState] = useState<'saving' | 'saved' | 'unsaved' | 'error' | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [classComments, setClassComments] = useState<Record<string, { text: string; skipped: boolean }>>({})
  // The pronoun the bank fills in (set once per student, remembered on the roster).
  const [pronoun, setPronoun] = useState<Pronoun | null>(null)
  // The name used in comments: confirmed on the roster (goes_by) or suggested from english_name until then.
  const [goesBy, setGoesBy] = useState<string | null>(null)
  const [calledDraft, setCalledDraft] = useState('')
  const [builderOpen, setBuilderOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const boxRef = useRef<HTMLTextAreaElement>(null)
  const [editingGrades, setEditingGrades] = useState(false)
  const [editGradeValues, setEditGradeValues] = useState<Record<string, string>>({})
  const [editNaValues, setEditNaValues] = useState<Record<string, boolean>>({})
  const [reviewStatus, setReviewStatus] = useState<{ admin_approved: boolean } | null>(null)

  // Load review status (admin approval only)
  useEffect(() => {
    ;(async () => {
      const { data: rev } = await supabase.from('report_card_reviews').select('admin_approved')
        .eq('student_id', studentId).eq('semester_id', semesterId).single().catch(() => ({ data: null }))
      setReviewStatus(rev || { admin_approved: false })
    })()
  }, [studentId, semesterId])

  // Autosave bookkeeping, declared before loadReport because a reload flushes a pending save first.
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingSave = useRef(false)
  const persistRef = useRef<() => Promise<void>>(async () => {})
  const loadReport = useCallback(async () => {
    // A reload must never throw away text typed since the last save.
    if (pendingSave.current) await persistRef.current()
    setLoading(true)
    setEditingGrades(false)
    const student = students.find((s: any) => s.id === studentId)
    if (!student) { setLoading(false); return }
    const semester = allSemesters.find((s: any) => s.id === semesterId)
    if (!semester) { setLoading(false); return }

    // ─── STEP 1: For active semesters, calculate from assessments and sync to semester_grades ───
    // The whole class is synced, not just this student, so the class averages
    // below reflect every assessment that has been scored.
    await syncSemesterGrades({ semesterId, semesterType: semester.type, englishClass: selectedClass, grade: Number(student.grade), students })

    // ─── STEP 2: Read this student's grades from semester_grades ───
    const { data: myGrades } = await supabase.from('semester_grades').select('*')
      .eq('student_id', studentId).eq('semester_id', semesterId)
    
    const domainGrades: Record<string, number | null> = {}
    const domainStudentNa: Record<string, boolean> = {}
    let behaviorGrade: string | null = null
    DOMAINS.forEach(d => { domainGrades[d] = null; domainStudentNa[d] = false })
    ;(myGrades || []).forEach((sg: any) => {
      if (sg.domain === 'overall') {
        behaviorGrade = sg.behavior_grade || null
      } else if (DOMAINS.includes(sg.domain)) {
        // final_grade (manual override) takes priority over calculated_grade
        domainGrades[sg.domain] = sg.final_grade ?? sg.calculated_grade ?? null
        domainStudentNa[sg.domain] = !!sg.is_na
      }
    })

    // Class-level N/A settings — applied OR'd with student-level
    const sgClass = (myGrades || []).find((sg: any) => sg.english_class)?.english_class || selectedClass
    const sgGrade = (myGrades || []).find((sg: any) => sg.grade)?.grade || student.grade
    const domainClassNa = await loadClassNa(semesterId, sgClass, Number(sgGrade), 'report_card')
    const domainNa: Record<string, boolean> = {}
    DOMAINS.forEach(d => { domainNa[d] = domainStudentNa[d] || domainClassNa[d] })

    const scoredDomains = DOMAINS.filter(d => !domainNa[d] && domainGrades[d] != null)
    const overallGrade = scoredDomains.length > 0 ? Math.round(scoredDomains.reduce((a: number, d) => a + (domainGrades[d] as number), 0) / scoredDomains.length * 10) / 10 : null
    const overallLetter = overallGrade != null ? getLetterGrade(overallGrade) : '\u2014'

    // ─── STEP 3: Class averages from semester_grades (same semester + same class + same grade) ───
    // Excludes students whose domain is marked N/A. Domains marked class-level N/A
    // return null (every student is N/A — no average to compute).
    const classAverages: Record<string, number | null> = {}
    const { data: classSemGrades } = await supabase.from('semester_grades').select('student_id, domain, final_grade, calculated_grade, is_na')
      .eq('semester_id', semesterId).eq('english_class', sgClass).eq('grade', sgGrade)
    DOMAINS.forEach(domain => {
      if (domainClassNa[domain]) { classAverages[domain] = null; return }
      const vals = (classSemGrades || []).filter((sg: any) => sg.domain === domain && !sg.is_na)
        .map((sg: any) => sg.final_grade ?? sg.calculated_grade).filter((v: any) => v != null) as number[]
      classAverages[domain] = vals.length > 0 ? Math.round(vals.reduce((a: number, b: number) => a + b, 0) / vals.length * 10) / 10 : null
    })

    // ─── STEP 4: Previous semester (just query semester_grades for previous semester) ───
    let prevDomainGrades: Record<string, number | null> | null = null
    let prevOverall: number | null = null
    let prevSemesterName: string | null = null

    const typeOrder: Record<string, number> = { archive: 0, fall_mid: 1, fall_final: 2, fall: 2, spring_mid: 3, spring_final: 4, spring: 4 }
    const getYearFromSem = (s: any) => { const m = s.name?.match(/\d{4}/); return m ? parseInt(m[0]) : 2025 }
    const sortedSems = [...allSemesters].sort((a: any, b: any) => {
      const yd = getYearFromSem(a) - getYearFromSem(b)
      return yd !== 0 ? yd : (typeOrder[a.type] || 0) - (typeOrder[b.type] || 0)
    })
    const semIdx = sortedSems.findIndex((s: any) => s.id === semesterId)
    const prevSem = semIdx > 0 ? sortedSems[semIdx - 1] : null
    if (prevSem) {
      const { data: prevGrades } = await supabase.from('semester_grades').select('*')
        .eq('student_id', studentId).eq('semester_id', prevSem.id)
      if (prevGrades && prevGrades.length > 0) {
        prevDomainGrades = {}
        DOMAINS.forEach(d => {
          const sg = prevGrades.find((g: any) => g.domain === d)
          prevDomainGrades![d] = sg ? (sg.final_grade ?? sg.calculated_grade ?? null) : null
        })
        const prevScored = DOMAINS.filter(d => prevDomainGrades![d] != null)
        prevOverall = prevScored.length > 0 ? Math.round(prevScored.reduce((a: number, d) => a + (prevDomainGrades![d] as number), 0) / prevScored.length * 10) / 10 : null
        prevSemesterName = prevSem.name
        if (prevScored.length === 0) { prevDomainGrades = null; prevOverall = null; prevSemesterName = null }
      }
    }

    // ─── STEP 5: Comment, teacher, reading, attendance, behavior, scaffolds, goals ───
    const { data: commentData } = await supabase.from('comments').select('text, is_skipped, hide_comparison').eq('student_id', studentId).eq('semester_id', semesterId).eq('report_type', 'report_card').limit(1).single()
    const teacher = resolveStudentTeacher(await loadTeachers(), student)
    const staff = await loadReportStaff()

    // Reviewer feedback flagged by a reviewing teacher/admin (graceful if migration not yet run)
    let reviewerNote: string | null = null
    let reviewerNoteAck = false
    let reviewerNoteByName: string | null = null
    try {
      const { data: reviewRows } = await supabase.from('report_card_reviews')
        .select('reviewer_note, reviewer_note_ack, reviewer_note_by')
        .eq('student_id', studentId).eq('semester_id', semesterId).limit(1)
      const reviewRow: any = reviewRows?.[0]
      if (reviewRow?.reviewer_note) {
        reviewerNote = reviewRow.reviewer_note
        reviewerNoteAck = !!reviewRow.reviewer_note_ack
        if (reviewRow.reviewer_note_by) {
          const { data: rb } = await supabase.from('teachers').select('name').eq('id', reviewRow.reviewer_note_by).limit(1)
          reviewerNoteByName = rb?.[0]?.name || null
        }
      }
    } catch { /* reviewer-note columns not migrated yet */ }

    const [readingRes, ltScoreRes, attRes, behaviorRes, scaffoldRes, goalsRes] = await Promise.all([
      supabase.from('reading_assessments').select('*').eq('student_id', studentId).order('date', { ascending: false }).limit(5),
      supabase.from('level_test_scores').select('level_test_id, raw_scores, calculated_metrics').eq('student_id', studentId),
      // This semester only: the report card counts this semester's absences, and holidays and field trips are taken out below.
      supabase.from('attendance').select('status, date').eq('student_id', studentId).gte('date', semester.start_date || '0000-01-01').lte('date', semester.end_date || '9999-12-31'),
      supabase.from('behavior_logs').select('id, date, type, note, behaviors, is_flagged').eq('student_id', studentId).order('date', { ascending: false }).limit(20),
      supabase.from('student_scaffolds').select('domain, scaffold_text, effectiveness').eq('student_id', studentId).eq('is_active', true),
      supabase.from('student_goals').select('goal_text, goal_type, completed_at').eq('student_id', studentId).eq('is_active', true),
    ])
    const attRecords = await withoutAwayDays((attRes.data || []) as { status: string; date: string }[], student?.grade ?? null)
    const attCounts = { present: 0, absent: 0, tardy: 0 }
    attRecords.forEach((r: any) => { if (r.status === 'present') attCounts.present++; else if (r.status === 'absent') attCounts.absent++; else if (r.status === 'tardy') attCounts.tardy++ })

    // Merge level test oral results with reading assessments — pick the most recent
    const ltScores = ltScoreRes.data || []
    let latestReading: any = readingRes.data?.[0] || null
    if (ltScores.length > 0) {
      const testIds = [...new Set(ltScores.map((s: any) => s.level_test_id))]
      const { data: ltTests } = await supabase.from('level_tests').select('id, created_at').in('id', testIds)
      const testDateMap: Record<string, string> = {}
      ltTests?.forEach((t: any) => { testDateMap[t.id] = t.created_at?.split('T')[0] || '' })
      ltScores.forEach((lt: any) => {
        const rec = levelTestToReadingRecord(lt, testDateMap[lt.level_test_id] || '', studentId)
        if (rec && (!latestReading || (rec.date || '') > (latestReading.date || ''))) latestReading = rec
      })
    }
    const behaviorLogs = behaviorRes.data || []

    // ─── STEP 6: Fact sheet. Everything here already exists somewhere in the app. ───
    const studentIds = students.map((x: any) => x.id)
    const [assessRes, pastCommentsRes, classCommentsRes, readingSemRes, widaRes, weightTable] = await Promise.all([
      supabase.from('assessments').select('id, name, date, type, domain, max_score, mixed, domain_split, question_map, rubric, standards').eq('semester_id', semesterId).eq('grade', sgGrade).eq('english_class', sgClass),
      supabase.from('comments').select('text, is_skipped, report_type, semester_id, updated_at').eq('student_id', studentId),
      supabase.from('comments').select('student_id, text, is_skipped').eq('semester_id', semesterId).eq('report_type', 'report_card').in('student_id', studentIds),
      semester.start_date ? supabase.from('reading_assessments').select('date, cwpm, reading_level, passage_level, notes').eq('student_id', studentId).gte('date', semester.start_date).order('date', { ascending: true }) : Promise.resolve({ data: [] as any[] }),
      supabase.from('student_wida_levels').select('domain, wida_level').eq('student_id', studentId),
      loadAssessmentWeights(),
    ])
    const assessments = assessRes.data || []
    const { data: myItemGrades } = assessments.length
      ? await supabase.from('grades').select('assessment_id, score, is_absent, is_exempt, domain_scores, rubric_scores, item_responses').eq('student_id', studentId).in('assessment_id', assessments.map((a: any) => a.id))
      : { data: [] as any[] }
    const itemGrades = myItemGrades || []
    // The progress report's letters: the composite from the assessments dated up to the midterm cutoff.
    // The progress report printed the running composite as it stood when it was written, and
    // nothing stored that. It is rebuilt here from the assessments dated up to the later of the
    // midterm cutoff and the day the progress-report comment was last saved, and an area
    // needs at least two assessments by then before a change is shown, so one early quiz cannot
    // pose as the October grade.
    let midterm: Record<string, number | null> | null = null
    const progressSaved = (pastCommentsRes.data || []).find((c: any) => c.semester_id === semesterId && c.report_type === 'progress_report')?.updated_at || null
    const midCutoff = midtermAsOf(semester.midterm_cutoff_date || null, progressSaved)
    if (midCutoff) {
      const upTo = assessmentsUpTo(assessments, midCutoff)
      if (upTo.length > 0) {
        midterm = {}
        DOMAINS.forEach(dom => {
          const items = itemsForDomain(dom, upTo, (a: any) => itemGrades.find((g: any) => g.assessment_id === a.id))
          const avg = items.length >= MIDTERM_MIN_PAPERS ? calcWeightedAvg(items, Number(sgGrade), null, sgClass, weightTable) : null
          midterm![dom] = avg == null ? null : Math.round(avg * 10) / 10
        })
        // No area had enough assessments: there is no column to show.
        if (DOMAINS.every(dom => midterm![dom] == null)) midterm = null
      }
    }
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    const monthOf = (iso: string | null) => iso ? MONTHS[Number(iso.split('-')[1]) - 1] : ''
    const dayOf = (iso: string | null) => iso ? `${Number(iso.split('-')[2])} ${monthOf(iso)}` : ''
    // What the progress report actually printed wins over the rebuild above.
    let midDate = midCutoff
    let midNote: string | null = midterm ? `Since ${monthOf(midCutoff)} is rebuilt from assessments dated up to ${dayOf(midCutoff)}; an area shows it only with ${MIDTERM_MIN_PAPERS} or more assessments by then.` : null
    const snap = await loadProgressSnapshot(studentId, semesterId)
    if (snap && SNAPSHOT_DOMAINS.some(dom => snap.grades[dom] != null)) {
      midterm = {}
      DOMAINS.forEach(dom => { midterm![dom] = snap.grades[dom] ?? null })
      midDate = snap.takenAt ? snap.takenAt.slice(0, 10) : midCutoff
      midNote = `Since ${monthOf(midDate)} is what the progress report printed${midDate ? ` on ${dayOf(midDate)}` : ''}.`
    }
    const factRows = letterRows(domainGrades, domainNa, midterm, prevDomainGrades)
    const readingSem = readingSemRes.data || []
    const rd = (r: any) => r ? { level: r.reading_level || r.passage_level || null, cwpm: r.cwpm ?? null, date: r.date || null } : null
    const widaRows = widaRes.data || []
    const widaAvg = widaRows.length ? Math.round(widaRows.reduce((a: number, r: any) => a + Number(r.wida_level || 0), 0) / widaRows.length) : null
    const facts: FactSheetFacts = {
      attendance: attRecords.length ? { absent: attCounts.absent, tardy: attCounts.tardy, total: attRecords.length } : null,
      readingNow: rd(latestReading), readingThen: rd(readingSem[0]),
      wida: widaAvg ? { level: widaAvg, name: WIDA_LEVELS.find((l: any) => l.level === widaAvg)?.name || '' } : null,
      behaviorCount: behaviorLogs.filter((b: any) => !semester.start_date || (b.date || '') >= semester.start_date).length,
    }
    const noticings = buildNoticings({
      cur: domainGrades, na: domainNa, midterm, prev: prevDomainGrades, assessments, grades: itemGrades,
      readingNotes: readingSem.map((r: any) => ({ date: r.date, notes: r.notes })),
      behaviorLogs: behaviorLogs.filter((b: any) => !semester.start_date || (b.date || '') >= semester.start_date),
      absences: attCounts.absent, tardies: attCounts.tardy, standardName: plainName,
    })
    const rubrics = rubricPieces(assessments, itemGrades)
    const assessedCodes = codesFromAssessments(assessments)
    // Everything parents have already read about this student: this semester's progress report in
    // full, then every earlier comment newest first (report card before progress report within a semester).
    const semRank = new Map(sortedSems.map((x: any, i: number) => [x.id, i]))
    // Archived semesters are hidden from the pickers but their comments are still worth reading; fetch the names the list lacks.
    const semNames = new Map<string, string>(allSemesters.map((x: any) => [x.id, x.name]))
    const unknownSemIds = Array.from(new Set((pastCommentsRes.data || []).map((c: any) => c.semester_id).filter((id: string) => id && !semNames.has(id))))
    if (unknownSemIds.length) {
      const { data: extra } = await supabase.from('semesters').select('id, name').in('id', unknownSemIds)
      ;(extra || []).forEach((x: any) => semNames.set(x.id, x.name))
    }
    const quotes: PriorComment[] = (pastCommentsRes.data || [])
      .filter((c: any) => c.text?.trim() && !c.is_skipped && !(c.semester_id === semesterId && c.report_type === 'report_card'))
      .sort((a: any, b: any) => ((semRank.get(b.semester_id) ?? -1) - (semRank.get(a.semester_id) ?? -1)) || ((a.report_type === 'report_card' ? 0 : 1) - (b.report_type === 'report_card' ? 0 : 1)))
      .map((c: any) => ({ text: c.text.trim(), label: `${REPORT_DOCUMENT_LABEL[c.report_type as ReportDocument]?.en || c.report_type} · ${semNames.get(c.semester_id) || 'earlier semester'}` }))
    const cmap: Record<string, { text: string; skipped: boolean }> = {}
    ;(classCommentsRes.data || []).forEach((c: any) => { cmap[c.student_id] = { text: (c.text || '').trim(), skipped: !!c.is_skipped } })
    setClassComments(cmap)

    setData({
      student, domainGrades, domainNa, domainStudentNa, domainClassNa, overallGrade, overallLetter, classAverages,
      classOverall: null,
      prevDomainGrades, prevOverall, prevSemesterName,
      comment: commentData?.text || '',
      commentSkipped: !!commentData?.is_skipped,
      teacherName: teacher?.name || currentTeacher?.name || '',
      teacherPhotoUrl: teacher?.photo_url || null,
      principalName: staff.principalName, principalNameKo: staff.principalNameKo, teamManager: staff.teamManager,
      semesterName: semester.name,
      // Use grade/class from semester_grades if available (historical accuracy), else current student
      semesterGrade: (myGrades || []).find((sg: any) => sg.grade)?.grade || student.grade,
      semesterClass: (myGrades || []).find((sg: any) => sg.english_class)?.english_class || student.english_class,
      latestReading,
      behaviorCount: behaviorLogs.length,
      behaviorLogs,
      behaviorGrade,
      totalAtt: attRecords.length,
      attCounts,
      scaffolds: scaffoldRes.data || [],
      goals: goalsRes.data || [],
      reviewerNote,
      reviewerNoteAck,
      reviewerNoteByName,
      factRows, sinceMidLabel: midterm ? `Since ${monthOf(midDate)}` : null, sinceLastLabel: prevDomainGrades && prevSem ? `Since ${prevSem.name.split(' ')[0]}` : null,
      sinceMidNote: midNote,
      facts, noticings, rubrics, quotes, assessedCodes,
    })
    setPronoun((student as any).pronoun || null)
    setGoesBy((student as any).goes_by || null)
    setCalledDraft(goesByFrom(student.english_name, (student as any).goes_by))
    setComment(commentData?.text || '')
    // The report card has no Skip: every student gets a comment.
    setCommentSkipped(false)
    setHideComparison(!!commentData?.hide_comparison)
    setLoading(false)
  }, [studentId, semesterId, students, allSemesters, selectedClass, currentTeacher])

  useEffect(() => { loadReport() }, [loadReport])

  // ─── Autosave ──────────────────────────────────────────────────────
  // The comment saves itself a second after typing stops, and at once when
  // Skip is toggled, when Next is pressed, or when the editor closes. One
  // activity line per sitting, not one per keystroke.
  const latest = useRef({ comment: '', commentSkipped: false, hideComparison: false })
  const loggedSave = useRef(false)
  useEffect(() => { latest.current = { comment, commentSkipped, hideComparison } }, [comment, commentSkipped, hideComparison])
  const studentName = data?.student?.english_name || ''
  const persist = useCallback(async () => {
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null }
    if (!pendingSave.current) return
    pendingSave.current = false
    const v = latest.current
    setSaveState('saving')
    const { error } = await supabase.from('comments').upsert({ student_id: studentId, semester_id: semesterId, report_type: 'report_card', text: v.comment.trim(), is_skipped: v.commentSkipped, hide_comparison: v.hideComparison, created_by: currentTeacher?.id || null, updated_at: new Date().toISOString() }, { onConflict: 'student_id,semester_id,report_type' })
    if (error) { pendingSave.current = true; setSaveState('error'); setSaveError(error.message); return }
    setSaveState('saved'); setSavedAt(Date.now()); setSaveError(null)
    setClassComments(prev => ({ ...prev, [studentId]: { text: v.comment.trim(), skipped: v.commentSkipped } }))
    if (!loggedSave.current) { loggedSave.current = true; logActivity('saved', `Report card comment · ${studentName}`) }
  }, [studentId, semesterId, currentTeacher, studentName])
  useEffect(() => { persistRef.current = persist }, [persist])
  const scheduleSave = (patch: Partial<typeof latest.current>, delay = 1000) => {
    latest.current = { ...latest.current, ...patch }
    pendingSave.current = true
    setSaveState('unsaved')
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(() => { persist() }, delay)
  }
  // Leaving the student flushes whatever is still pending.
  useEffect(() => () => { if (pendingSave.current) persist() }, [persist])

  // Who is still missing a comment, for the written count and the Next button.
  const hasComment = (id: string) => { const c = classComments[id]; return !!(c && (c.text || c.skipped)) }
  const writtenCount = students.filter((x: any) => hasComment(x.id)).length
  const rosterIdx = students.findIndex((x: any) => x.id === studentId)
  const nextUp = nextWithoutComment(students, studentId, hasComment) || (rosterIdx >= 0 && rosterIdx < students.length - 1 ? students[rosterIdx + 1] : null)
  const goNext = async () => { await persist(); if (nextUp && onSelectStudent) onSelectStudent(nextUp.id) }

  // Earlier versions: what is in the box now is kept first, so putting back
  // the wrong version can be undone from the same list.
  const putBackVersion = async (text: string) => {
    await persist()
    const kept = await keepBeforePutBack({ studentId, semesterId, reportType: 'report_card', text: latest.current.comment, teacherId: currentTeacher?.id || null })
    if (!kept) { showToast('Could not keep the current text, so nothing was changed.', { tone: 'error' }); return false }
    setComment(text)
    latest.current = { ...latest.current, comment: text }
    pendingSave.current = true
    await persist()
    if (pendingSave.current) return false
    showToast('Earlier version put back. The text it replaced is in Earlier versions.')
    logActivity('edited', `Report card comment · earlier version put back · ${studentName}`)
    return true
  }

  // The grey line under the box.
  const hints = useMemo(() => data ? commentChecks({
    text: commentSkipped ? '' : comment, studentName: goesByFrom(data.student.english_name, goesBy), rosterNames: students.map((x: any) => goesByFrom(x.english_name, x.goes_by)),
    otherComments: Object.entries(classComments).filter(([id, c]) => id !== studentId && c.text).map(([id, c]) => ({ text: c.text, label: students.find((x: any) => x.id === id)?.english_name || 'another student' })),
  }) : [], [data, comment, commentSkipped, classComments, students, studentId, goesBy])

  const savePronoun = async (p: Pronoun) => {
    const prev = pronoun
    setPronoun(p)
    const { error } = await supabase.from('students').update({ pronoun: p, updated_at: new Date().toISOString() }).eq('id', studentId)
    if (error) { setPronoun(prev); showToast(error.message?.includes('pronoun') ? /* supabase/migration-comment-phrases.sql */ partNeedsUpdate({ en: 'Saving the pronoun', ko: '대명사 저장' }, { en: 'comment phrases', ko: '코멘트 문구' }, lang === 'ko') : `Error: ${error.message}`, { tone: 'error' }); return }
    ;(students.find((x: any) => x.id === studentId) || {} as any).pronoun = p
    logActivity('edited', `Pronoun set · ${studentName} · ${p}`)
  }
  const calledName = goesByFrom(data?.student?.english_name, goesBy)
  const saveCalled = async () => {
    const next = calledDraft.trim()
    if (!next || next === calledName) { setCalledDraft(calledName); return }
    const prev = goesBy
    setGoesBy(next)
    const { error } = await supabase.from('students').update({ goes_by: next, updated_at: new Date().toISOString() }).eq('id', studentId)
    if (error) { setGoesBy(prev); setCalledDraft(goesByFrom(data?.student?.english_name, prev)); showToast(error.message?.includes('goes_by') ? /* supabase/migration-goes-by.sql */ partNeedsUpdate({ en: 'Saving the name used in comments', ko: '코멘트에 쓰는 이름 저장' }, { en: 'goes-by name', ko: '부르는 이름' }, lang === 'ko') : `Error: ${error.message}`, { tone: 'error' }); return }
    ;(students.find((x: any) => x.id === studentId) || {} as any).goes_by = next
    logActivity('edited', `Called ${next} in comments · ${studentName}`)
  }
  const putDraft = (text: string, mode: 'replace' | 'append') => {
    const next = mode === 'append' && comment.trim() ? `${comment.replace(/\s+$/, '')}\n\n${text}` : text
    setComment(next); scheduleSave({ comment: next }); setBuilderOpen(false)
    setTimeout(() => { boxRef.current?.focus() }, 0)
  }
  // Auto-saves immediately so the chart toggle persists without a comment save
  const toggleHideComparison = async () => {
    const next = !hideComparison
    setHideComparison(next)
    const { error } = await supabase.from('comments').upsert({ student_id: studentId, semester_id: semesterId, report_type: 'report_card', hide_comparison: next, text: comment.trim(), is_skipped: commentSkipped, created_by: currentTeacher?.id || null, updated_at: new Date().toISOString() }, { onConflict: 'student_id,semester_id,report_type' })
    if (error) { setHideComparison(!next); showToast(error.message?.includes('hide_comparison') ? partNeedsUpdate({ en: 'Hiding the class comparison', ko: '반 비교 숨기기' }, { en: 'hide comparison', ko: '비교 숨기기' }, lang === 'ko') : `Error: ${error.message}`, { tone: 'error' }) }
    else { showToast(next ? 'Class comparison hidden' : 'Class comparison shown'); logActivity('edited', `Report card · ${data?.student?.english_name || ''} · class comparison ${next ? 'hidden' : 'shown'}`) }
  }

  const acknowledgeReviewerNote = async () => {
    setAckingNote(true)
    const { error } = await supabase.from('report_card_reviews')
      .update({ reviewer_note_ack: true }).eq('student_id', studentId).eq('semester_id', semesterId)
    if (error) showToast(`Error: ${error.message}`)
    else { setData(prev => prev ? { ...prev, reviewerNoteAck: true } : prev); showToast('Marked as reviewed'); logActivity('edited', `Reviewer note read · ${data?.student?.english_name || ''}`) }
    setAckingNote(false)
  }

  // ─── Print Handler ──────────────────────────────────────────────────

  const handlePrint = () => {
    if (!data) return
    const d = data, s = d.student
    logActivity('printed', `Report card · ${s.english_name}`)
    const pw = window.open('', '_blank')
    if (!pw) return
    pw.document.write(`<!DOCTYPE html><html><head><title>Report Card — ${s.english_name}</title><style>${reportCardCss(false)}</style></head><body>${reportCardHtml(s, d, comment, commentSkipped, hideComparison)}${reportCardShrinkScript(true)}</body></html>`)
    pw.document.close()
  }

  // ─── Render ─────────────────────────────────────────────────────────

  if (loading) return <Loading kind="quiet" rows={5} />
  if (!data) return <div className="py-12 text-center text-text-tertiary">Could not load report data.</div>

  const d = data, s = d.student
  const gc = d.overallGrade != null ? letterColor(d.overallLetter) : '#94a3b8'
  const pct = (d.overallGrade || 0) / 100
  const radius = 50, stroke = 8, circ = 2 * Math.PI * radius
  // Semester-over-semester comparison is disabled for all grades
  const hideGrowth = true

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          {reviewStatus && (reviewStatus.admin_approved
            ? <span className="mr-2"><Stamp kind="approved" size="sm" /></span>
            : (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[length:calc(11.5px*var(--ts))] font-medium bg-paper-2 text-text-tertiary">
              <Circle size={11} /> Awaiting admin approval
            </span>
          ))}
          <span className="text-[length:calc(11.5px*var(--ts))] text-ink-3 tabular-nums">{writtenCount} of {students.length} written{semester?.comments_due_date ? ` · Comments due ${new Date(semester.comments_due_date + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}</span>
        </div>
        <div className="flex items-center gap-2">
          {reviewStatus && !reviewStatus.admin_approved && (
            <span className="text-[length:calc(11.5px*var(--ts))] text-warn">Needs admin approval to print</span>
          )}
          <button onClick={handlePrint}
            disabled={reviewStatus != null && !reviewStatus.admin_approved}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-[length:calc(13px*var(--ts))] font-medium border border-border hover:bg-surface-alt disabled:opacity-40 disabled:cursor-not-allowed">
            <Printer size={15} /> Print report card
          </button>
        </div>
      </div>

      {/* Card container — warm paper bg */}
      <div className="rounded-xl overflow-hidden shadow-sm" style={{ background: '#f5f0eb' }}>

        {/* ─── Header ─── */}
        <div className="bg-navy px-7 py-5 text-white flex justify-between items-center">
          <div>
            <div className="text-[length:calc(12px*var(--ts))] opacity-50 font-medium">Daewoo Elementary School</div>
            <div className="text-[length:calc(22px*var(--ts))] font-bold mt-1 font-display">{d.semesterName} Report Card</div>
            <div className="text-[length:calc(11.5px*var(--ts))] opacity-75 mt-0.5 font-semibold tracking-wide">Daewoo English Village</div>
          </div>
          <div className="w-[52px] h-[52px] rounded-full bg-white/95 flex items-center justify-center shadow-lg flex-shrink-0">
            <img src="/logo.png" alt="" className="w-9 h-9 object-contain" onError={(e: any) => { (e.target as HTMLImageElement).style.display = 'none' }} />
          </div>
        </div>

        {/* ─── Student Info — 4 columns + donut ─── */}
        <div className="bg-white px-7 py-3.5" style={{ borderBottom: '1px solid #C8CED8' }}>
          <div className="grid gap-x-4" style={{ gridTemplateColumns: '1.2fr 0.8fr 0.8fr 0.8fr auto' }}>
            {/* Row 1 */}
            <InfoCell label="이름 / Name" value={`${s.korean_name}  ${s.english_name}`} bold />
            <InfoCell label="학년 / Grade" value={d.semesterGrade || s.grade} />
            <InfoCell label="반 / Korean Class" value={`${s.korean_class}반`} />
            <InfoCell label="번호 / Class Number" value={`${s.class_number}번`} />
            {/* Donut — spans 2 rows */}
            <div className="flex items-center justify-center pl-2" style={{ gridRow: '1 / 3' }}>
              <div className="relative" style={{ width: 100, height: 100 }}>
                <svg width="100" height="100" viewBox="0 0 120 120">
                  <circle cx="60" cy="60" r={radius} fill="none" stroke="#C8CED8" strokeWidth={stroke} />
                  <circle cx="60" cy="60" r={radius} fill="none" stroke={gc} strokeWidth={stroke}
                    strokeDasharray={`${pct * circ} ${circ}`} strokeLinecap="round"
                    style={{ transform: 'rotate(-90deg)', transformOrigin: 'center' }} />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <div className="text-[length:calc(26px*var(--ts))] font-extrabold text-navy leading-none">{d.overallLetter}</div>
                  <div className="text-[length:calc(13px*var(--ts))] font-semibold text-text-tertiary mt-0.5">{d.overallGrade != null ? `${d.overallGrade.toFixed(1)}%` : ''}</div>
                  {(() => { const dl = hideGrowth ? null : growthDelta(d.overallGrade, d.prevOverall); return dl ? <div className="text-[length:calc(11.5px*var(--ts))] font-bold leading-tight" style={{ color: dl.color }}>{dl.arrow} {dl.val}</div> : null })()}
                </div>
              </div>
            </div>
            {/* Row 2 */}
            <InfoCell label="영어반 / English Class" value={d.semesterClass || s.english_class} />
            <InfoCell label="담당 / Teacher" value={d.teacherName} />
            <InfoCell label="Team Manager" value={d.teamManager || REPORT_STAFF_DEFAULT.teamManager} />
            <InfoCell label="교장 / Principal" value={<>{d.principalName || REPORT_STAFF_DEFAULT.principalName}{d.principalNameKo ? <span className="font-medium text-[#94a3b8]"> {d.principalNameKo}</span> : null}</>} />
          </div>
        </div>

        {/* ─── Score Tiles ─── */}
        <div className="bg-white px-7 py-5" style={{ borderBottom: '1px solid #C8CED8' }}>
          <div className="flex items-center justify-between mb-3.5">
            <div className="text-[length:calc(12px*var(--ts))] text-[#94a3b8] font-semibold">Academic Performance{!hideGrowth && d.prevSemesterName && <span className="font-normal text-[#b8b0a6]"> &nbsp;·&nbsp; ▲▼ vs {d.prevSemesterName}</span>}</div>
            {!editingGrades ? (canEdit ? (
              <button onClick={() => {
                const eg: Record<string, string> = {}
                const en: Record<string, boolean> = {}
                DOMAINS.forEach(dom => {
                  eg[dom] = d.domainGrades[dom] != null ? String(d.domainGrades[dom]) : ''
                  en[dom] = !!d.domainStudentNa[dom]
                })
                eg.behavior = d.behaviorGrade || ''
                setEditGradeValues(eg)
                setEditNaValues(en)
                setEditingGrades(true)
              }} className="inline-flex items-center gap-1 text-[length:calc(11.5px*var(--ts))] text-accent font-medium hover:underline cursor-pointer"><Pencil size={11} aria-hidden /> Edit grades</button>
            ) : null) : (
              <div className="flex items-center gap-2">
                <button onClick={() => setEditingGrades(false)} className="text-[length:calc(11.5px*var(--ts))] text-text-tertiary hover:text-bad">Cancel</button>
                <button onClick={async () => {
                  const student = students.find((s: any) => s.id === studentId)
                  // Save to semester_grades with class snapshot
                  for (const dom of DOMAINS) {
                    const isNa = !!editNaValues[dom]
                    const val = parseFloat(editGradeValues[dom])
                    if (isNa) {
                      const row: any = {
                        student_id: studentId, semester_id: semesterId, domain: dom, is_na: true,
                        english_class: student?.english_class || selectedClass, grade: student?.grade,
                      }
                      if (!isNaN(val)) row.final_grade = val
                      await supabase.from('semester_grades').upsert(row, { onConflict: 'student_id,semester_id,domain' })
                    } else if (!isNaN(val)) {
                      await supabase.from('semester_grades').upsert({
                        student_id: studentId, semester_id: semesterId, domain: dom, final_grade: val, is_na: false,
                        english_class: student?.english_class || selectedClass, grade: student?.grade,
                      }, { onConflict: 'student_id,semester_id,domain' })
                    } else {
                      await supabase.from('semester_grades').delete().eq('student_id', studentId).eq('semester_id', semesterId).eq('domain', dom)
                    }
                  }
                  // Save behavior
                  if (editGradeValues.behavior) {
                    await supabase.from('semester_grades').upsert({
                      student_id: studentId, semester_id: semesterId, domain: 'overall', behavior_grade: editGradeValues.behavior,
                      english_class: student?.english_class || selectedClass, grade: student?.grade,
                    }, { onConflict: 'student_id,semester_id,domain' })
                  }
                  setEditingGrades(false)
                  showToast('Grades saved')
                  logActivity('saved', `Report card grades edited by hand · ${student?.english_name || ''} · ${DOMAINS.filter(dom => !isNaN(parseFloat(editGradeValues[dom]))).map(dom => `${dom} ${editGradeValues[dom]}`).join(', ')}${editGradeValues.behavior ? ` · behavior ${editGradeValues.behavior}` : ''}`)
                  loadReport()
                }} className="px-3 py-1 rounded-lg text-[length:calc(11.5px*var(--ts))] font-semibold bg-accent text-white hover:bg-accent-hover">Save</button>
              </div>
            )}
          </div>
          {editingGrades ? (
            <div className="grid grid-cols-5 gap-2.5">
              {DOMAINS.map((dom) => {
                const classNa = !!d.domainClassNa[dom]
                const isNa = classNa || !!editNaValues[dom]
                return (
                  <div key={dom} className={`rounded-xl border-[1.5px] ${isNa ? 'border-[#94a3b8] bg-[#f5f5f5]' : 'border-border bg-white'} p-3.5 text-center`}>
                    <div className="text-[length:calc(11.5px*var(--ts))] text-[#64748b] font-semibold mb-2">{DOMAIN_SHORT[dom]}</div>
                    {isNa ? (
                      <div className="text-[length:calc(18px*var(--ts))] font-bold text-[#94a3b8] py-2 leading-none">N/A</div>
                    ) : (
                      <>
                        <input type="number" min={0} max={100} step={0.1} value={editGradeValues[dom] || ''}
                          onChange={e => setEditGradeValues(prev => ({ ...prev, [dom]: e.target.value }))}
                          className="w-full text-center text-[length:calc(18px*var(--ts))] font-bold px-2 py-1.5 border border-border rounded-lg outline-none focus:border-navy"
                          placeholder="--" />
                        <div className="text-[length:calc(11.5px*var(--ts))] text-text-tertiary mt-1">%</div>
                      </>
                    )}
                    {classNa ? (
                      <div className="text-[length:calc(11.5px*var(--ts))] text-[#94a3b8] mt-2 leading-tight">Class N/A · change in Class overview</div>
                    ) : (
                      <button onClick={() => setEditNaValues(prev => ({ ...prev, [dom]: !prev[dom] }))}
                        className={`text-[length:calc(11.5px*var(--ts))] mt-2 px-2 py-0.5 rounded font-medium ${isNa ? 'bg-[#94a3b8] text-white hover:bg-[#64748b]' : 'bg-white text-text-secondary border border-border hover:bg-surface-alt'}`}>
                        {isNa ? 'Remove N/A' : 'Mark N/A'}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          ) : (
          <div className="grid grid-cols-5 gap-2.5">
            {DOMAINS.map((dom) => {
              if (d.domainNa[dom]) return (
                <div key={dom} className="rounded-xl border border-border bg-[#f5f5f5] p-3.5 text-center flex flex-col justify-center" style={{ minHeight: 90 }}>
                  <div className="text-[length:calc(11.5px*var(--ts))] text-[#64748b] font-semibold">{DOMAIN_SHORT[dom]}</div>
                  <div className="text-[length:calc(20px*var(--ts))] font-bold text-[#94a3b8] mt-2 leading-none">N/A</div>
                  <div className="text-[length:calc(11.5px*var(--ts))] text-[#94a3b8] mt-1">Not assessed</div>
                </div>
              )
              const v = d.domainGrades[dom]
              if (v == null) return <div key={dom} className="rounded-xl border border-border p-3.5 text-center text-text-tertiary text-[length:calc(12px*var(--ts))]">--</div>
              const g = getLetterGrade(v)
              const dl = hideGrowth ? null : growthDelta(v, d.prevDomainGrades?.[dom])
              return (
                <div key={dom} className={`rounded-xl border-[1.5px] ${tileBgClass(v)} p-3.5 text-center`}>
                  <div className="text-[length:calc(11.5px*var(--ts))] text-[#64748b] font-semibold">{DOMAIN_SHORT[dom]}</div>
                  <div className="text-[length:calc(28px*var(--ts))] font-extrabold text-[#1e293b] mt-2 leading-none">{v.toFixed(1)}%</div>
                  <div className="text-[length:calc(15px*var(--ts))] font-bold mt-1" style={{ color: letterColor(g) }}>{g}</div>
                  {dl && <div className="text-[length:calc(11.5px*var(--ts))] font-bold mt-0.5" style={{ color: dl.color }}>{dl.arrow} {dl.val}</div>}
                </div>
              )
            })}
          </div>
          )}
        </div>
        {/* ─── Class Comparison (bars: student vs class) ─── */}
        <div className="bg-white px-7 pt-5 pb-4" style={{ borderBottom: '1px solid #C8CED8' }}>
          <div className="flex items-center justify-between mb-3">
            <div className="text-[length:calc(12px*var(--ts))] text-[#94a3b8] font-semibold">Class comparison</div>
            <div className="flex items-center gap-4">
              {!hideComparison && (
                <div className="flex items-center gap-3 text-[length:calc(11.5px*var(--ts))] text-[#94a3b8]">
                  <span className="flex items-center gap-1"><span className="inline-block w-3.5 h-2 rounded-sm" style={{ background: RADAR_STUDENT }} /> This student</span>
                  <span className="flex items-center gap-1"><span className="inline-block h-2.5" style={{ borderLeft: `2px dashed ${RADAR_CLASS}` }} /> Class average</span>
                </div>
              )}
              {canEdit && (
                <label className="print:hidden flex items-center gap-1.5 text-[length:calc(11.5px*var(--ts))] text-text-secondary cursor-pointer select-none">
                  <input type="checkbox" checked={hideComparison} onChange={toggleHideComparison} />
                  Hide for this student
                </label>
              )}
            </div>
          </div>
          {hideComparison ? (
            <div className="text-[length:calc(11.5px*var(--ts))] text-[#94a3b8] italic py-2">Class comparison hidden for this student (not assessed against the class average).</div>
          ) : (
            <ComparisonBars domainGrades={d.domainGrades} domainNa={d.domainNa} classAverages={d.classAverages} />
          )}
        </div>

        {/* ─── Fact sheet + comment (the editor; the fact sheet and controls are screen only) ─── */}
        <div className="bg-white px-7 py-5" style={{ borderBottom: '1px solid #C8CED8' }}>
          <div className="flex flex-wrap items-start gap-x-10 gap-y-6">
            <FactSheet className="print:hidden" rows={d.factRows} sinceMidLabel={d.sinceMidLabel} sinceLastLabel={d.sinceLastLabel} sinceMidNote={d.sinceMidNote} facts={d.facts} noticings={d.noticings} rubrics={d.rubrics} />
            <div className="min-w-0 max-w-[760px]" style={{ flex: '999 1 480px' }}>
              <div className="flex items-start justify-between gap-4 mb-2.5 flex-wrap">
                <div>
                  <label htmlFor="rc-comment" className="block text-[length:calc(12px*var(--ts))] text-[#94a3b8] font-semibold">Report card comment</label>
                  <div className="text-[length:calc(14px*var(--ts))] font-bold text-[#1e293b] leading-tight mt-0.5">{d.teacherName} Teacher<span className="font-normal text-[#94a3b8] text-[length:calc(11.5px*var(--ts))]"> &middot; {d.semesterClass || s.english_class} Class</span></div>
                </div>
                {canEdit && (
                  <div className="print:hidden flex items-center gap-4 flex-wrap mt-1">
                    <div className="flex items-center gap-1 text-[length:calc(11.5px*var(--ts))] text-text-secondary" role="group" aria-label="Pronoun">
                      <span className={pronoun ? '' : 'text-warn font-semibold'}>{pronoun ? 'Pronoun' : 'Pronoun?'}</span>
                      {PRONOUNS.map(p => (
                        <button key={p} type="button" onClick={() => savePronoun(p)} aria-pressed={pronoun === p}
                          className={`px-1.5 py-0.5 rounded text-[length:calc(11.5px*var(--ts))] ${pronoun === p ? 'bg-ink text-paper font-semibold' : 'text-[#64748b] hover:bg-[#f1f5f9]'}`}>{p}</button>
                      ))}
                    </div>
                    <label className="flex items-center gap-1.5 text-[length:calc(11.5px*var(--ts))] text-text-secondary">
                      <span>Called</span>
                      <input value={calledDraft} onChange={(e: any) => setCalledDraft(e.target.value)} onBlur={saveCalled} onKeyDown={(e: any) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                        aria-label="Name used in comments" className={`h-6 px-1.5 rounded border text-[length:calc(11.5px*var(--ts))] w-[120px] bg-white text-[#1e293b] outline-none focus:border-navy ${goesBy ? 'border-[#C8CED8]' : 'border-dashed border-[#94a3b8]'}`} />
                      {!goesBy && <span className="text-[length:calc(11.5px*var(--ts))] text-[#94a3b8]">suggested, press Enter to keep</span>}
                    </label>
                  </div>
                )}
              </div>
              <PriorComments comments={d.quotes} className="print:hidden mb-4" />
              {canEdit && currentDoc === 'progress_report' && (
                <div className="print:hidden mb-2.5 flex items-center justify-between gap-3 rounded-lg border border-warn/30 bg-warn-soft px-3 py-2 text-[length:calc(11.5px*var(--ts))] text-warn">
                  <span>This box is the end-of-semester report card comment. Mid-semester comments belong on the progress report.</span>
                  {onGoToProgress && <button onClick={onGoToProgress} className="shrink-0 font-semibold underline">Open the progress report</button>}
                </div>
              )}
              {canEdit && d.reviewerNote && !d.reviewerNoteAck && (
                <div className="mb-2.5 rounded-lg border border-warn/30 bg-warn-soft p-2.5 print:hidden">
                  <div className="flex items-center gap-1.5 mb-1">
                    <AlertTriangle size={13} className="text-warn" />
                    <span className="text-[length:calc(11.5px*var(--ts))] font-semibold text-warn">Reviewer feedback{d.reviewerNoteByName ? ` from ${d.reviewerNoteByName}` : ''} — please review</span>
                  </div>
                  <p className="text-[length:calc(12px*var(--ts))] text-warn whitespace-pre-wrap leading-relaxed">{d.reviewerNote}</p>
                  <div className="flex justify-end mt-1.5">
                    <button onClick={acknowledgeReviewerNote} disabled={ackingNote}
                      className="px-2.5 py-1 rounded-md text-[length:calc(11.5px*var(--ts))] font-medium border border-warn/40 bg-surface text-warn hover:border-warn disabled:opacity-40">
                      {ackingNote ? 'Saving…' : 'Mark as reviewed'}
                    </button>
                  </div>
                </div>
              )}
              <textarea id="rc-comment" ref={boxRef} value={comment} onChange={(e: any) => { setComment(e.target.value); scheduleSave({ comment: e.target.value }) }} rows={12}
                disabled={commentSkipped || !canEdit}
                placeholder={!canEdit ? "Read-only — only this class's teacher can edit the comment." : (commentSkipped ? 'Skipped — untick above to write a comment.' : "Write this student's report card comment…")}
                className={`ink-dries${(saveState === 'unsaved' || saveState === 'saving') && canEdit && !commentSkipped ? ' is-wet' : ''} w-full px-5 py-4 border border-[#C8CED8] rounded-xl text-[length:calc(15px*var(--ts))] outline-none focus:border-navy resize-y leading-[1.7] min-h-[300px] ${(commentSkipped || !canEdit) ? 'bg-[#f5f5f5] text-text-tertiary cursor-not-allowed' : 'bg-[#fafaf8] text-[#1e293b]'}`} />
              {hints.length > 0 && (
                <p className="print:hidden mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[length:calc(11.5px*var(--ts))] text-[#64748b] tabular-nums">
                  {hints.map((h, i) => <span key={i}>{h.text}</span>)}
                </p>
              )}
              {canEdit ? (
                <div className="print:hidden flex items-center justify-between gap-4 flex-wrap mt-3">
                  <div className="flex items-center gap-4 flex-wrap">
                  <button type="button" onClick={() => setBuilderOpen(true)} className="text-[length:calc(12px*var(--ts))] font-semibold text-accent underline underline-offset-[3px] hover:text-accent-hover py-1">Build a comment</button>
                  <EarlierVersionsButton open={historyOpen} onToggle={() => setHistoryOpen(o => !o)} />
                  <span className={`inline-flex items-center gap-1.5 text-[length:calc(11.5px*var(--ts))] ${saveState === 'error' ? 'text-warn' : 'text-[#64748b]'}`} aria-live="polite">
                    {saveState === 'saved' && savedAt ? <DrawnCheck key={savedAt} size={12} /> : null}
                    {saveState === 'saving' ? 'Saving…'
                      : saveState === 'unsaved' ? 'Typing…'
                      : saveState === 'error' ? `Could not save${saveError ? `: ${saveError}` : ''}. Your text is still here; it will try again when you type.`
                      : saveState === 'saved' && savedAt ? `Saved ${new Date(savedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
                      : commentSkipped ? 'No comment on the printed report.' : 'Saves on its own as you type.'}
                  </span>
                  </div>
                  {onSelectStudent && (
                    <button onClick={goNext} disabled={!nextUp}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-[length:calc(12.5px*var(--ts))] font-semibold bg-accent text-white hover:bg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed">
                      {nextUp ? `Next: ${nextUp.english_name}` : 'Last student'} {nextUp && <ChevronRight size={14} />}
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-[length:calc(11.5px*var(--ts))] text-[#94a3b8] italic mt-2"><Lock size={11} /> Viewing {selectedClass}&apos;s report card — leave feedback in Review &amp; Approve.</div>
              )}
              {canEdit && historyOpen && (
                <CommentHistory studentId={studentId} semesterId={semesterId} reportType="report_card" current={comment} canEdit={canEdit} onPutBack={putBackVersion} />
              )}
            </div>
            {canEdit && builderOpen && (
              <CommentBuilder
                student={{ id: studentId, name: calledName, pronoun, grade: Number(d.semesterGrade || s.grade) || null }}
                scores={Object.fromEntries(DOMAINS.map(dom => [dom, d.domainNa[dom] ? null : d.domainGrades[dom]]))}
                behaviorGrade={d.behaviorGrade} wida={d.facts.wida?.level ?? null} doc="report_card"
                classComments={Object.entries(classComments).filter(([id, c]) => id !== studentId && c.text).map(([, c]) => c.text)}
                existingText={comment} classKey={{ cls: d.semesterClass || s.english_class, grade: Number(d.semesterGrade || s.grade), semester }} assessedCodes={d.assessedCodes}
                facts={{ cwpmNow: d.facts.readingNow?.cwpm ?? null, cwpmThen: d.facts.readingThen?.cwpm ?? null, levelNow: d.facts.readingNow?.level ?? null, levelThen: d.facts.readingThen?.level ?? null, absences: d.attCounts.absent, rubric: d.rubrics[0] ? Object.fromEntries(d.rubrics[0].criteria.filter(c => c.score != null).map(c => [c.label, c.score as number])) : null }}
                onSetPronoun={savePronoun} onInsert={putDraft} onClose={() => setBuilderOpen(false)} />
            )}
          </div>
        </div>

        {/* ─── Grading Scale + Footer ─── */}
        <div className="bg-white px-7 py-4">
          <div className="text-[length:calc(12px*var(--ts))] text-[#94a3b8] font-semibold mb-2.5">Grading scale</div>
          <div className="flex gap-1 flex-wrap">
            {SCALE_DISPLAY.map((r: any) => (
              <span key={r.letter + r.range} className="px-2 py-0.5 rounded bg-[#EDF1F8] border border-[#C8CED8] text-[length:calc(11.5px*var(--ts))] inline-flex gap-1">
                <strong style={{ color: letterColor(r.letter) }}>{r.letter}</strong>
                <span className="text-[#94a3b8]">{r.range}</span>
              </span>
            ))}
          </div>
          <div className="text-center mt-4 pt-3 text-[length:calc(11.5px*var(--ts))] text-[#b8b0a6] tracking-wider" style={{ borderTop: '1px solid #C8CED8' }}>
            Daewoo Elementary School &middot; Daewoo English Village &middot; {d.semesterName}
          </div>
        </div>

      </div>
    </div>
  )
}

// ─── Report Card HTML (shared by single + batch print) ──────────────

// Horizontal student-vs-class bars, one row per domain.
// Student score shown unrounded; class average printed as a number too.
function comparisonBarsHtml(domainGrades: Record<string, number | null>, domainNa: Record<string, boolean>, classAverages: Record<string, number | null>): string {
  return DOMAINS.map(dom => {
    const na = !!domainNa[dom]
    const v = na ? null : domainGrades[dom]
    const cv = classAverages?.[dom]
    if (na || v == null) {
      return `<div style="display:grid;grid-template-columns:118px 1fr;align-items:center;gap:14px;padding:6px 0">
        <div style="font-size:11px;font-weight:600;color:#475569">${DOMAIN_SHORT[dom]}</div>
        <div style="font-size:10px;color:#94a3b8;font-style:italic">${na ? 'N/A — not assessed' : 'No grade recorded'}</div>
      </div>`
    }
    const w = Math.max(2, Math.min(100, v))
    const tick = cv != null ? `<div style="position:absolute;top:-3px;bottom:-3px;left:${Math.min(100, cv)}%;width:0;border-left:2px dashed ${RADAR_CLASS}"></div>` : ''
    return `<div style="display:grid;grid-template-columns:118px 1fr 44px 62px;align-items:center;gap:14px;padding:6px 0">
      <div style="font-size:11px;font-weight:600;color:#475569">${DOMAIN_SHORT[dom]}</div>
      <div style="position:relative;height:15px;background:#EDF1F8;border-radius:8px;border:1px solid #DFE4EB">
        <div style="position:absolute;left:0;top:0;bottom:0;width:${w}%;background:${RADAR_STUDENT};border-radius:8px"></div>
        ${tick}
      </div>
      <div style="font-size:12px;font-weight:700;color:${RADAR_STUDENT};white-space:nowrap;text-align:right">${v.toFixed(1)}</div>
      <div style="font-size:10px;color:#b45309;white-space:nowrap;text-align:right">${cv != null ? 'avg ' + cv.toFixed(1) : ''}</div>
    </div>`
  }).join('')
}

// Full report card page (header → info → tiles → comparison → comment → scale).
// The comment band flexes to fill the page; its box is class="cmt" so the print
// wrapper's shrink script can auto-fit a long comment to one page.
function reportCardHtml(s: any, d: any, comment: string, commentSkipped: boolean, hideComparison: boolean): string {
  const gc = d.overallGrade != null ? letterColor(d.overallLetter) : '#94a3b8'
  const pct = (d.overallGrade || 0) / 100
  const radius = 50, stroke = 8, circ = 2 * Math.PI * radius
  const displayGrade = d.semesterGrade || s.grade
  const displayClass = d.semesterClass || s.english_class
  // Semester-over-semester comparison is disabled for all grades
  const hideGrowth = true
  const overallDelta = hideGrowth ? null : growthDelta(d.overallGrade, d.prevOverall)

  const tiles = DOMAINS.map((dom) => {
    if (d.domainNa[dom]) return `<div style="text-align:center;padding:14px 8px;border:1.5px solid #e2e8f0;border-radius:12px;background:#f5f5f5">
      <div style="font-size:11px;color:#64748b;font-weight:600">${DOMAIN_SHORT[dom]}</div>
      <div style="font-size:20px;font-weight:800;color:#94a3b8;margin-top:6px">N/A</div>
      <div style="font-size:9px;color:#94a3b8;margin-top:3px">Not assessed</div>
    </div>`
    const v = d.domainGrades[dom]; if (v == null) return '<div style="text-align:center;padding:14px 8px;border:1.5px solid #e2e8f0;border-radius:12px">--</div>'
    const g = getLetterGrade(v); const t = tileBgPrint(v)
    const dlt = hideGrowth ? null : growthDelta(v, d.prevDomainGrades?.[dom])
    return `<div style="text-align:center;padding:14px 8px;background:${t.bg};border:1.5px solid ${t.border};border-radius:12px">
      <div style="font-size:11px;color:#64748b;font-weight:600">${DOMAIN_SHORT[dom]}</div>
      <div style="font-size:26px;font-weight:800;color:#1e293b;margin-top:6px">${v.toFixed(1)}%</div>
      <div style="font-size:14px;font-weight:700;color:${letterColor(g)};margin-top:3px">${g}</div>
      ${dlt ? `<div style="font-size:9px;font-weight:700;color:${dlt.color};margin-top:2px">${dlt.arrow} ${dlt.val}</div>` : ''}
    </div>`
  }).join('')

  const scaleHtml = SCALE_DISPLAY.map((r: any) => `<span style="padding:2px 7px;border-radius:4px;background:#EDF1F8;border:1px solid #C8CED8;font-size:9px;display:inline-flex;gap:4px;margin:1px"><strong style="color:${letterColor(r.letter)}">${r.letter}</strong><span style="color:#94a3b8">${r.range}</span></span>`).join(' ')

  const comparisonBand = hideComparison ? '' : `<div style="background:#fdfcfa;padding:16px 28px 14px;border-bottom:1px solid #C8CED8">
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
      <div style="font-size:10px;letter-spacing:2px;text-transform:uppercase;color:#94a3b8;font-weight:600">Class Comparison</div>
      <div style="font-size:8px;color:#94a3b8"><span style="display:inline-flex;align-items:center;gap:4px;margin-right:12px"><span style="width:14px;height:8px;border-radius:2px;background:${RADAR_STUDENT};display:inline-block"></span> This student</span><span style="display:inline-flex;align-items:center;gap:4px"><span style="display:inline-block;border-left:2px dashed ${RADAR_CLASS};height:11px"></span> Class average</span></div>
    </div>
    ${comparisonBarsHtml(d.domainGrades, d.domainNa, d.classAverages || {})}
  </div>`

  const commentInner = commentSkipped
    ? `<div style="flex:1 1 auto;display:flex;align-items:center;justify-content:center;color:#cbd5e1;font-style:italic;font-size:12px">Comment intentionally omitted for this student.</div>`
    : `<div style="font-size:14px;font-weight:700;color:#1e293b;margin-bottom:8px">${d.teacherName} Teacher<span style="font-weight:400;color:#94a3b8;font-size:11px"> &middot; ${displayClass} Class</span></div>
       <div class="cmt" style="flex:1 1 auto;min-height:0;overflow:hidden;background:#fafaf8;border-radius:10px;padding:16px 18px;border:1px solid #C8CED8"><div class="cmt-body" style="font-size:16px;line-height:1.65;color:#374151;white-space:pre-wrap">${comment || '<em style="color:#94a3b8">No comment entered.</em>'}</div></div>`

  return `<div class="card">
  <div style="background:#647FBC;padding:18px 28px;color:white;display:flex;justify-content:space-between;align-items:center">
    <div><div style="font-size:10px;opacity:0.5;letter-spacing:2.5px;text-transform:uppercase">Daewoo Elementary School</div>
    <div style="font-size:22px;font-weight:700;margin-top:4px;font-family:Georgia,serif">${d.semesterName} Report Card</div>
    <div style="font-size:11px;opacity:0.75;margin-top:2px;font-weight:600;letter-spacing:0.5px">Daewoo English Village</div></div>
    <div style="width:52px;height:52px;border-radius:50%;background:rgba(255,255,255,0.95);display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,0.2)"><img src="/logo.png" style="width:36px;height:36px;object-fit:contain" onerror="this.style.display='none'" /></div>
  </div>
  <div style="background:#fdfcfa;padding:14px 28px;border-bottom:1px solid #C8CED8">
    <div style="display:grid;grid-template-columns:1.2fr 0.8fr 0.8fr 0.8fr auto;gap:0 14px">
      <div style="padding:5px 0;border-bottom:1px solid #DFE4EB"><div style="font-size:9px;color:#94a3b8;font-weight:600">Name</div><div style="font-size:13px;font-weight:700;margin-top:1px">${s.korean_name}  ${s.english_name}</div></div>
      <div style="padding:5px 0;border-bottom:1px solid #DFE4EB"><div style="font-size:9px;color:#94a3b8;font-weight:600">Grade</div><div style="font-size:13px;font-weight:600;margin-top:1px">${displayGrade}</div></div>
      <div style="padding:5px 0;border-bottom:1px solid #DFE4EB"><div style="font-size:9px;color:#94a3b8;font-weight:600">Korean Class</div><div style="font-size:13px;font-weight:600;margin-top:1px">${s.korean_class}반</div></div>
      <div style="padding:5px 0;border-bottom:1px solid #DFE4EB"><div style="font-size:9px;color:#94a3b8;font-weight:600">Class Number</div><div style="font-size:13px;font-weight:600;margin-top:1px">${s.class_number}번</div></div>
      <div style="grid-row:1/3;display:flex;align-items:center;justify-content:center;padding-left:8px">
        <div style="position:relative;width:104px;height:104px">
          <svg width="104" height="104" viewBox="0 0 120 120"><circle cx="60" cy="60" r="${radius}" fill="none" stroke="#C8CED8" stroke-width="${stroke}"/>
          <circle cx="60" cy="60" r="${radius}" fill="none" stroke="${gc}" stroke-width="${stroke}" stroke-dasharray="${pct * circ} ${circ}" stroke-linecap="round" transform="rotate(-90 60 60)"/></svg>
          <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center">
            <div style="font-size:27px;font-weight:800;color:#647FBC;line-height:1.05">${d.overallLetter}</div>
            <div style="font-size:13px;font-weight:600;color:#64748b">${d.overallGrade != null ? d.overallGrade.toFixed(1) + '%' : ''}</div>
            ${overallDelta ? `<div style="font-size:9px;font-weight:700;color:${overallDelta.color};line-height:1.2">${overallDelta.arrow} ${overallDelta.val}</div>` : ''}
          </div>
        </div>
      </div>
      <div style="padding:5px 0;border-bottom:1px solid #DFE4EB"><div style="font-size:9px;color:#94a3b8;font-weight:600">English Class</div><div style="font-size:13px;font-weight:600;margin-top:1px">${displayClass}</div></div>
      <div style="padding:5px 0;border-bottom:1px solid #DFE4EB"><div style="font-size:9px;color:#94a3b8;font-weight:600">Teacher</div><div style="font-size:13px;font-weight:600;margin-top:1px">${d.teacherName}</div></div>
      <div style="padding:5px 0;border-bottom:1px solid #DFE4EB"><div style="font-size:9px;color:#94a3b8;font-weight:600">Team Manager</div><div style="font-size:13px;font-weight:600;margin-top:1px">${prEsc(d.teamManager || REPORT_STAFF_DEFAULT.teamManager)}</div></div>
      <div style="padding:5px 0;border-bottom:1px solid #DFE4EB"><div style="font-size:9px;color:#94a3b8;font-weight:600">Principal</div><div style="font-size:13px;font-weight:600;margin-top:1px">${principalHtml(d)}</div></div>
    </div>
  </div>
  <div style="background:#fdfcfa;padding:18px 28px 22px;border-bottom:1px solid #C8CED8">
    <div style="font-size:10px;letter-spacing:2px;text-transform:uppercase;color:#94a3b8;font-weight:600;margin-bottom:12px">Academic Performance${(!hideGrowth && d.prevSemesterName) ? `<span style="text-transform:none;letter-spacing:0;font-weight:500;color:#b8b0a6"> &nbsp;·&nbsp; ▲▼ change vs ${d.prevSemesterName}</span>` : ''}</div>
    <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:10px">${tiles}</div>
  </div>
  ${comparisonBand}
  <div style="background:#fdfcfa;padding:18px 28px;border-bottom:1px solid #C8CED8;flex:1 1 auto;min-height:0;overflow:hidden;display:flex;flex-direction:column">
    ${commentSkipped ? '' : `<div style="font-size:10px;letter-spacing:2px;text-transform:uppercase;color:#94a3b8;font-weight:600;margin-bottom:10px">Teacher's Comment</div>`}
    ${commentInner}
  </div>
  <div style="background:#fdfcfa;padding:14px 28px">
    <div style="font-size:10px;letter-spacing:2px;text-transform:uppercase;color:#94a3b8;font-weight:600;margin-bottom:8px">Grading Scale</div>
    <div style="display:flex;gap:3px;flex-wrap:wrap">${scaleHtml}</div>
    <div style="text-align:center;margin-top:14px;padding-top:10px;border-top:1px solid #C8CED8;font-size:10px;color:#b8b0a6;letter-spacing:1px">Daewoo Elementary School · Daewoo English Village · ${d.semesterName}</div>
  </div>
  </div>`
}

// One-page card CSS; the card is a fixed-height flex column so the comment box is bounded.
function reportCardCss(batch: boolean): string {
  return `*{box-sizing:border-box}
  body{font-family:'Segoe UI',Arial,sans-serif;padding:0;margin:0;color:#222;font-size:12px;background:#f5f0eb;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .card{max-width:760px;margin:24px auto;overflow:hidden;background:#f5f0eb;display:flex;flex-direction:column;height:281mm;border-radius:14px;box-shadow:0 2px 12px rgba(0,0,0,0.08)${batch ? ';page-break-after:always;break-after:page' : ''}}
  ${batch ? '.card:last-child{page-break-after:auto;break-after:auto}' : ''}
  @media print{@page{size:A4;margin:8mm}body{padding:0}.card{height:281mm;margin:0;box-shadow:none;border-radius:0}}`
}

// Fits each comment's font to its page-bounded box, then optionally prints.
// Runs after fonts + layout have settled and leaves a safety margin, because the
// print raster can render a hair taller than the on-screen measurement — without
// the margin an off-by-one-line overflow gets clipped by the fixed-height card.
function reportCardShrinkScript(autoPrint: boolean, maxFs = 24): string {
  return `<script>
  function fitComments(){
    document.querySelectorAll('.cmt').forEach(function(box){
      var body = box.querySelector('.cmt-body'); if (!body) return;
      // Available inner height of the (flex-filled, page-bounded) box, minus padding,
      // minus a safety margin (~1.5 lines) so print rounding can never clip the last line.
      // We size the TEXT element — a flex-grown box reports scrollHeight === clientHeight
      // until it actually overflows, so the box's own scrollHeight can't be measured.
      var SAFE = 22;
      var target = box.clientHeight - 32 - SAFE;
      var fs = parseFloat(getComputedStyle(body).fontSize) || 16, g = 0;
      // Grow the text to fill the box (kills dead space under short comments)
      while (body.scrollHeight <= target && fs < ${maxFs} && g < 80) { fs += 0.5; body.style.fontSize = fs + 'px'; g++; }
      // Shrink until the text fits within target — down to a small floor rather than overflow
      g = 0;
      while (body.scrollHeight > target && fs > 8 && g < 200) { fs -= 0.5; body.style.fontSize = fs + 'px'; body.style.lineHeight = (fs > 12 ? 1.5 : 1.4).toString(); g++; }
    });
    ${autoPrint ? 'setTimeout(function(){ window.print(); }, 80);' : ''}
  }
  window.addEventListener('load', function(){
    var ready = (document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve();
    ready.then(function(){ requestAnimationFrame(function(){ requestAnimationFrame(fitComments); }); });
  });
  </script>`
}

// ─── Progress report: one table, two sizes ────────────────────────
// Design B: a navy band, the student's details, one table with each area's
// grade, score and a bar against the class, and the comment when there is
// one. One builder makes both sizes: the half page (two to
// an A4 sheet, cut across the middle) whenever the comment fits in a few
// lines or there is none, and the full page when it is longer. Nothing is
// shrunk to make a half page fit; the comment's length picks the size. The
// same HTML is the on-screen preview, so what the teacher sees is what
// prints.

type ProgressEntry = { name: string; size: ProgressSize; full: string; half: string }
const PR = { navy: '#2f4a7a', ink: '#1e293b', muted: '#5b6472', rule: '#cfd6e2', track: '#e9edf3', shade: '#f4f6fa' }
const prEsc = (v: any) => String(v ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] as string))

function progressCardHtml(s: any, d: any, comment: string, size: ProgressSize = 'full'): string {
  const half = size === 'half'
  const f = (n: number) => `${Math.round(n * (half ? 0.86 : 1) * 10) / 10}px`
  const naMap: Record<string, boolean> = d.domainNa || {}
  const hide = !!d.hideComparison
  const text = d.commentSkipped ? '' : (comment || '').trim()
  const cols = hide ? '156px 60px 72px minmax(0,1fr)' : '156px 60px 72px minmax(0,1fr) 90px'
  const eyebrow = `font-size:${f(10)};letter-spacing:1.4px;text-transform:uppercase;color:${PR.muted};font-weight:600`
  const cell = (label: string, value: string) => `<div style="display:flex;flex-direction:column;gap:2px;min-width:0"><span style="${eyebrow}">${label}</span><span style="font-size:${f(14)};font-weight:600;color:${PR.ink};overflow-wrap:anywhere;line-height:1.25">${value}</span></div>`
  const grade = d.semesterGrade || s.grade, cls = d.semesterClass || s.english_class

  const header = `<div style="background:${PR.navy};color:#fff;padding:${half ? '12px 28px' : '28px 40px 24px'};display:flex;justify-content:space-between;align-items:center;flex:none"><div style="display:flex;flex-direction:column;gap:${half ? 2 : 5}px"><span style="font-size:${f(10)};letter-spacing:2px;text-transform:uppercase;opacity:.8">Daewoo Elementary School · English Program</span><span style="font-size:${f(28)};font-weight:700;line-height:1;letter-spacing:-.3px">Progress Report</span><span style="font-size:${f(12.5)};opacity:.85">${prEsc(d.semesterName)} · Mid-semester</span></div><div style="width:${half ? 40 : 56}px;height:${half ? 40 : 56}px;border-radius:50%;background:#fff;display:flex;align-items:center;justify-content:center;flex:none"><img src="/logo.png" alt="" style="width:${half ? 28 : 40}px;height:${half ? 28 : 40}px;object-fit:contain" onerror="this.style.display='none'"></div></div>`

  const identity = `<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:${f(10)} 20px;padding:${half ? '10px 0' : '20px 0 18px'};border-bottom:1px solid ${PR.rule}">${cell('Name', `${prEsc(s.english_name)} <span style="font-weight:500;color:${PR.muted}">${prEsc(s.korean_name)}</span>`)}${cell('Grade', prEsc(grade))}${cell('Korean class', `${prEsc(s.korean_class)}반 · ${prEsc(s.class_number)}번`)}${cell('English class', prEsc(cls))}${cell('Teacher', prEsc(d.teacherName))}${cell('Team manager', prEsc(d.teamManager || REPORT_STAFF_DEFAULT.teamManager))}${cell('Principal', principalHtml(d))}${cell('Overall', d.overallGrade != null ? `<span style="color:${PR.navy};font-weight:700">${prEsc(d.overallLetter)}</span> · ${d.overallGrade.toFixed(1)}%` : '—')}</div>`

  const rowStyle = `display:grid;grid-template-columns:${cols};gap:${f(14)};align-items:center;height:${half ? 26 : 40}px;border-bottom:1px solid #e2e8f0`
  const head = `<div style="display:grid;grid-template-columns:${cols};gap:${f(14)};align-items:baseline;padding-bottom:${f(6)};border-bottom:2px solid ${PR.ink};${eyebrow}"><span>Area</span><span>Grade</span><span style="text-align:right">Score</span>${hide ? '' : '<span>Compared with the class</span><span style="text-align:right">Class average</span>'}</div>`
  const rows = DOMAINS.map(dom => {
    const name = `<span style="font-size:${f(13.5)};font-weight:600">${prEsc(DOMAIN_SHORT[dom])}</span>`
    const dash = `<span style="font-size:${f(18)};font-weight:800;color:#94a3b8">—</span>`
    const note = (t: string) => `<span style="grid-column:span ${hide ? 2 : 3};font-size:${f(12)};color:${PR.muted};font-style:italic">${t}</span>`
    if (naMap[dom]) return `<div style="${rowStyle}">${name}${dash}${note('Not assessed this semester')}</div>`
    const v = d.domainGrades?.[dom]
    if (v == null) return `<div style="${rowStyle}">${name}${dash}${note('Not graded yet this semester')}</div>`
    const cv = d.classAverages?.[dom]
    const bar = `<div style="position:relative;height:${half ? 8 : 10}px;background:${PR.track};border-radius:2px"><div style="position:absolute;left:0;top:0;bottom:0;width:${Math.max(1, Math.min(100, v))}%;background:${PR.navy};border-radius:2px"></div>${cv != null ? `<div style="position:absolute;left:${Math.min(100, cv)}%;top:-4px;bottom:-4px;width:2px;background:${PR.ink}"></div>` : ''}</div>`
    const avg = `<span style="font-size:${f(12)};text-align:right;color:${PR.muted};font-variant-numeric:tabular-nums">${cv != null ? `${cv.toFixed(1)}%` : '—'}</span>`
    return `<div style="${rowStyle}">${name}<span style="font-size:${f(19)};font-weight:800;color:${PR.navy}">${prEsc(getLetterGrade(v))}</span><span style="font-size:${f(13.5)};text-align:right;font-variant-numeric:tabular-nums">${v.toFixed(1)}%</span>${hide ? '' : bar + avg}</div>`
  }).join('')
  const graded = DOMAINS.filter(dom => !naMap[dom] && d.domainGrades?.[dom] != null).length
  const overall = d.overallGrade != null
    ? `<span style="font-size:${f(20)};font-weight:800;color:${PR.navy}">${prEsc(d.overallLetter)}</span><span style="font-size:${f(13.5)};font-weight:700;text-align:right;font-variant-numeric:tabular-nums">${d.overallGrade.toFixed(1)}%</span><span style="grid-column:span ${hide ? 1 : 2};font-size:${f(11.5)};color:${PR.muted}">The average of the ${graded === 1 ? 'one area' : `${graded} areas`} graded so far.</span>`
    : `<span style="font-size:${f(20)};font-weight:800;color:#94a3b8">—</span><span style="grid-column:span ${hide ? 2 : 3};font-size:${f(11.5)};color:${PR.muted}">No areas graded yet.</span>`
  const overallRow = `<div style="display:grid;grid-template-columns:${cols};gap:${f(14)};align-items:center;height:${half ? 30 : 46}px;border-bottom:2px solid ${PR.ink};background:${PR.shade}"><span style="font-size:${f(13.5)};font-weight:700;padding-left:8px">Overall</span>${overall}</div>`
  const scale = `<div style="display:flex;gap:16px;align-items:center;padding-top:${f(8)};font-size:${f(10.5)};color:${PR.muted}">${hide ? '' : `<span style="display:inline-flex;align-items:center;gap:6px"><span style="display:inline-block;width:14px;height:8px;background:${PR.navy};border-radius:2px"></span>${prEsc(s.english_name)}</span><span style="display:inline-flex;align-items:center;gap:6px"><span style="display:inline-block;width:2px;height:12px;background:${PR.ink}"></span>Class average</span>`}</div>`
  // The whole scale, plus and minus included, so a B+ on the page can be read off it.
  const scaleRow = `<div style="display:flex;flex-wrap:wrap;gap:3px 10px;padding-top:${f(6)};font-size:${f(10)};color:${PR.muted}">${SCALE_DISPLAY.map(r => `<span style="white-space:nowrap"><b style="color:${PR.ink}">${r.letter}</b> ${r.range.replace('-', '–').replace('%', '')}</span>`).join('')}</div>`

  const who = `<span style="font-size:${f(11)};color:${PR.muted}">${prEsc(d.teacherName)} · ${prEsc(cls)} class</span>`
  const commentBlock = !text ? '' : half
    ? `<div style="display:flex;flex-direction:column;gap:4px;padding-top:10px"><div style="display:flex;justify-content:space-between;align-items:baseline"><span style="${eyebrow}">Teacher's comment</span>${who}</div><div style="font-size:12px;line-height:1.45;color:${PR.ink};white-space:pre-wrap">${prEsc(text)}</div></div>`
    : `<div class="cmt" style="display:flex;flex-direction:column;gap:6px;flex:1 1 auto;min-height:120px;padding:16px 0"><div style="display:flex;justify-content:space-between;align-items:baseline"><span style="${eyebrow}">Teacher's comment</span>${who}</div><div class="cmt-body" style="font-size:13.5px;line-height:1.6;color:${PR.ink};white-space:pre-wrap">${prEsc(text)}</div></div>`


  return `<div class="pr" style="display:flex;flex-direction:column;height:100%;background:#fff;color:${PR.ink};font-family:'Segoe UI',Arial,sans-serif;box-sizing:border-box">${header}<div style="flex:1 1 auto;min-height:0;display:flex;flex-direction:column;padding:${half ? '0 28px 12px' : '0 40px 28px'}">${identity}<div style="display:flex;flex-direction:column;padding-top:${f(12)}">${head}${rows}${overallRow}${scale}${scaleRow}</div>${commentBlock}</div></div>`
}

/** The print page: A4 sheets, each a full page or two half pages with a dashed cut line between them. */
function progressPrintCss(): string {
  return `*{box-sizing:border-box}body{margin:0;background:#e9e8e3;font-family:'Segoe UI',Arial,sans-serif;color:#1e293b;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.sheet{width:194mm;height:280mm;margin:16px auto;background:#fff;box-shadow:0 2px 12px rgba(0,0,0,.08);overflow:hidden;display:flex;flex-direction:column;page-break-after:always;break-after:page}
.sheet:last-child{page-break-after:auto;break-after:auto}
.full{height:280mm;overflow:hidden}
.half{height:140mm;overflow:hidden;position:relative}
.half:first-child::after{content:'';position:absolute;left:0;right:0;bottom:0;border-top:1px dashed #94a3b8}
.cut{position:absolute;right:8px;top:4px;font-size:9px;color:#94a3b8;letter-spacing:1px;text-transform:uppercase}
@page{size:A4;margin:8mm}
@media print{body{background:#fff}.sheet{margin:0;box-shadow:none}}`
}

function progressSheetsHtml(entries: ProgressEntry[], fullForAll: boolean): string {
  const sheets = packSheets(entries.map(e => ({ size: fullForAll ? 'full' as ProgressSize : e.size, item: e })))
  return sheets.map(sh => sh.kind === 'full'
    ? `<div class="sheet"><div class="full">${sh.item.full}</div></div>`
    : `<div class="sheet"><div class="half">${sh.top.half}</div><div class="half">${sh.bottom ? sh.bottom.half : '<span class="cut">cut along the dashed line</span>'}</div></div>`).join('')
}

// ─── Print one progress report ──────────────────────────────────
function printProgressReport(s: any, d: any, comment: string, snapshot?: SnapshotRow[]) {
  const pw = window.open('', '_blank')
  if (!pw) return
  logActivity('printed', `Progress report · ${s.english_name}`)
  // What this print showed, for the report card's "since October".
  if (snapshot) saveProgressSnapshot(snapshot)
  const text = d.commentSkipped ? '' : comment
  const size = progressSizeFor(text, !!d.commentSkipped)
  const body = size === 'half'
    ? `<div class="sheet"><div class="half">${progressCardHtml(s, d, text, 'half')}</div><div class="half"><span class="cut">cut along the dashed line</span></div></div>`
    : `<div class="sheet"><div class="full">${progressCardHtml(s, d, text, 'full')}</div></div>`
  pw.document.write(`<!DOCTYPE html><html><head><title>Progress Report — ${prEsc(s.english_name)}</title><style>${progressPrintCss()}</style></head><body>${body}${reportCardShrinkScript(true, 15)}</body></html>`)
  pw.document.close()
}

// ─── Batch Print All Progress Reports ────────────────────────────────
function BatchPrintButton({ students, semesterId, className: cls, kind = 'progress', allSemesters = [], scope = 'class', grade, initialFullForAll = false, hideComparisonAll = false }: { students: any[]; semesterId: string; className: string; kind?: 'progress' | 'report_card'; allSemesters?: any[]; scope?: 'class' | 'grade'; grade?: Grade; initialFullForAll?: boolean; hideComparisonAll?: boolean }) {
  const [generating, setGenerating] = useState(false)
  const [progress, setProgress] = useState({ current: 0, total: 0 })
  const [previewHtml, setPreviewHtml] = useState<string | null>(null)
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const { currentTeacher, showToast } = useApp()
  // Progress reports keep every student's card in both sizes, so the preview
  // can switch between half pages where they fit and full pages for everyone.
  const [progressEntries, setProgressEntries] = useState<ProgressEntry[]>([])
  // The grades each progress report in the preview shows; written when it is printed.
  const [pendingSnapshot, setPendingSnapshot] = useState<SnapshotRow[]>([])
  const [progressHead, setProgressHead] = useState('')
  const [fullForAll, setFullForAll] = useState(initialFullForAll)
  const assembleProgress = (entries: ProgressEntry[], head: string, all: boolean) => head + progressSheetsHtml(entries, all) + reportCardShrinkScript(false, 15) + '</body></html>'
  const summary = sheetSummary(packSheets(progressEntries.map(e => ({ size: fullForAll ? 'full' as ProgressSize : e.size, item: e }))))

  const handleStart = async () => {
    if (scope !== 'grade' && students.length === 0) return
    setGenerating(true)
    setProgress({ current: 0, total: scope === 'grade' ? 0 : students.length })

    try {
      if (scope === 'grade') {
        // ── Whole-grade report cards (admin), sorted by Korean homeroom then number ──
        const { data: semData } = await supabase.from('semesters').select('name').eq('id', semesterId).single()
        const semesterName = semData?.name || ''
        const staff = await loadReportStaff()
        const { data: studentRows } = await supabase.from('students').select('*')
          .eq('grade', grade).eq('is_active', true).in('english_class', PLACED_ENGLISH_CLASSES as unknown as string[])
        const kOrder = (kc: string) => { const i = (KOREAN_CLASSES as unknown as string[]).indexOf(kc); return i < 0 ? 99 : i }
        const gradeStudents = [...(studentRows || [])].sort((a, b) => (kOrder(a.korean_class) - kOrder(b.korean_class)) || ((a.class_number || 0) - (b.class_number || 0)))
        if (gradeStudents.length === 0) { showToast('No students found for this grade.'); return }
        const gIds = gradeStudents.map(s => s.id)
        setProgress({ current: 0, total: gradeStudents.length })

        const semType = allSemesters.find((s: any) => s.id === semesterId)?.type
        for (const ec of PLACED_ENGLISH_CLASSES as unknown as string[]) {
          const inClass = gradeStudents.filter(s => s.english_class === ec)
          if (inClass.length) await syncSemesterGrades({ semesterId, semesterType: semType, englishClass: ec, grade: Number(grade), students: inClass })
        }

        const [gradesRes, settingsRes, commentsRes, teachersRes] = await Promise.all([
          supabase.from('semester_grades').select('student_id, domain, final_grade, calculated_grade, is_na').eq('semester_id', semesterId).in('student_id', gIds),
          loadGradeClassNa(semesterId, Number(grade), kind === 'report_card' ? 'report_card' : 'progress_report'),
          supabase.from('comments').select('student_id, text, is_skipped, hide_comparison').eq('semester_id', semesterId).eq('report_type', 'report_card').in('student_id', gIds),
          loadTeachers(),
        ])
        const teachers = teachersRes
        const commentMap: Record<string, any> = {}
        ;(commentsRes.data || []).forEach((c: any) => { commentMap[c.student_id] = c })
        const classNa: Record<string, Record<string, boolean>> = {}
        ;(settingsRes || []).forEach((r: any) => { if (!DOMAINS.includes(r.domain)) return; if (!classNa[r.english_class]) classNa[r.english_class] = {}; classNa[r.english_class][r.domain] = !!r.is_na })
        const sGrades: Record<string, Record<string, number | null>> = {}
        const sNa: Record<string, Record<string, boolean>> = {}
        ;(gradesRes.data || []).forEach((sg: any) => {
          if (!DOMAINS.includes(sg.domain)) return
          if (!sGrades[sg.student_id]) sGrades[sg.student_id] = {}
          if (!sNa[sg.student_id]) sNa[sg.student_id] = {}
          sGrades[sg.student_id][sg.domain] = sg.final_grade ?? sg.calculated_grade ?? null
          sNa[sg.student_id][sg.domain] = !!sg.is_na
        })
        // Each student is compared to their own English class average
        const classAvg: Record<string, Record<string, number | null>> = {}
        ;(PLACED_ENGLISH_CLASSES as unknown as string[]).forEach(ec => {
          const inClass = gradeStudents.filter(s => s.english_class === ec)
          const avg: Record<string, number | null> = {}
          DOMAINS.forEach(dom => {
            if (classNa[ec] && classNa[ec][dom]) { avg[dom] = null; return }
            const vals = inClass.map(s => (sNa[s.id] && sNa[s.id][dom]) ? null : (sGrades[s.id] ? sGrades[s.id][dom] : null)).filter((v): v is number => v != null)
            avg[dom] = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length * 10) / 10 : null
          })
          classAvg[ec] = avg
        })
        // Previous semester for growth deltas
        const typeOrder: Record<string, number> = { archive: 0, fall_mid: 1, fall_final: 2, fall: 2, spring_mid: 3, spring_final: 4, spring: 4 }
        const getYear = (s: any) => { const m = s.name?.match(/\d{4}/); return m ? parseInt(m[0]) : 2025 }
        const sortedSems = [...allSemesters].sort((a: any, b: any) => { const yd = getYear(a) - getYear(b); return yd !== 0 ? yd : (typeOrder[a.type] || 0) - (typeOrder[b.type] || 0) })
        const idx = sortedSems.findIndex((s: any) => s.id === semesterId)
        const prevSem = idx > 0 ? sortedSems[idx - 1] : null
        let prevSemesterName: string | null = null
        const prevByStudent: Record<string, Record<string, number | null>> = {}
        if (prevSem) {
          prevSemesterName = prevSem.name
          const { data: prevGrades } = await supabase.from('semester_grades').select('student_id, domain, final_grade, calculated_grade').eq('semester_id', prevSem.id).in('student_id', gIds)
          ;(prevGrades || []).forEach((sg: any) => { if (!DOMAINS.includes(sg.domain)) return; if (!prevByStudent[sg.student_id]) prevByStudent[sg.student_id] = {}; prevByStudent[sg.student_id][sg.domain] = sg.final_grade ?? sg.calculated_grade ?? null })
        }

        const head = `<!DOCTYPE html><html><head><title>Report Cards — Grade ${grade}</title><style>${reportCardCss(true)} .sep{max-width:760px;margin:24px auto;height:1100px;display:flex;flex-direction:column;align-items:center;justify-content:center;page-break-after:always;break-after:page;background:#f5f0eb;text-align:center}@media print{.sep{height:281mm;margin:0}}</style></head><body>`
        let body = ''
        let lastK: string | null = null
        for (let i = 0; i < gradeStudents.length; i++) {
          const student = gradeStudents[i]
          if (student.korean_class !== lastK) {
            lastK = student.korean_class
            const kCount = gradeStudents.filter(s => s.korean_class === lastK).length
            body += `<div class="sep"><div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#94a3b8">Daewoo Elementary School · Grade ${grade}</div><div style="font-size:52px;font-weight:800;color:#647FBC;font-family:Georgia,serif;margin-top:10px">${student.korean_class}반</div><div style="font-size:13px;color:#64748b;margin-top:8px">${kCount} report card${kCount === 1 ? '' : 's'}</div></div>`
          }
          const ec = student.english_class
          const domainGrades: Record<string, number | null> = {}
          const domainNa: Record<string, boolean> = {}
          DOMAINS.forEach(dom => { domainGrades[dom] = sGrades[student.id] ? (sGrades[student.id][dom] ?? null) : null; domainNa[dom] = !!(sNa[student.id] && sNa[student.id][dom]) || !!(classNa[ec] && classNa[ec][dom]) })
          const scored = DOMAINS.filter(dom => !domainNa[dom] && domainGrades[dom] != null)
          const overallGrade = scored.length ? Math.round(scored.reduce((a, dom) => a + (domainGrades[dom] as number), 0) / scored.length * 10) / 10 : null
          const overallLetter = overallGrade != null ? getLetterGrade(overallGrade) : '—'
          const prevDomainGrades = prevByStudent[student.id] || null
          let prevOverall: number | null = null
          if (prevDomainGrades) { const ps = DOMAINS.filter(dom => prevDomainGrades[dom] != null); prevOverall = ps.length ? Math.round(ps.reduce((a, dom) => a + (prevDomainGrades[dom] as number), 0) / ps.length * 10) / 10 : null }
          const c = commentMap[student.id]
          const teacher = resolveStudentTeacher(teachers, student)
          const data = {
            domainGrades, domainNa, classAverages: classAvg[ec] || {}, prevDomainGrades, prevOverall, prevSemesterName,
            overallGrade, overallLetter, semesterName,
            teacherName: teacher?.name || '', teacherPhotoUrl: teacher?.photo_url || null,
            principalName: staff.principalName, principalNameKo: staff.principalNameKo, teamManager: staff.teamManager,
            semesterGrade: student.grade, semesterClass: student.english_class,
          }
          body += reportCardHtml(student, data, c?.text || '', !!c?.is_skipped, hideComparisonAll || !!c?.hide_comparison)
          setProgress({ current: i + 1, total: gradeStudents.length })
        }
        setPreviewHtml(head + body + reportCardShrinkScript(false) + '</body></html>')
      } else {
      const isCard = kind === 'report_card'
      // Load semester name, staff names + class N/A settings once for the whole class
      const { data: semData } = await supabase.from('semesters').select('name').eq('id', semesterId).single()
      const staff = await loadReportStaff()
      const teachers = await loadTeachers()
      const semesterName = semData?.name || ''
      const grade = students[0]?.grade
      const studentIds = students.map(s => s.id)
      await syncSemesterGrades({ semesterId, semesterType: allSemesters.find((s: any) => s.id === semesterId)?.type, englishClass: cls, grade: Number(grade), students })
      const domainClassNa = await loadClassNa(semesterId, cls, Number(grade), kind === 'report_card' ? 'report_card' : 'progress_report')

      // Class averages: the report card's comparison band and the progress report's graph
      const classAverages: Record<string, number | null> = {}
      const prevByStudent: Record<string, Record<string, number | null>> = {}
      let prevSemesterName: string | null = null
      {
        const { data: classSemGrades } = await supabase.from('semester_grades').select('student_id, domain, final_grade, calculated_grade, is_na')
          .eq('semester_id', semesterId).eq('english_class', cls).eq('grade', grade)
        DOMAINS.forEach(domain => {
          if (domainClassNa[domain]) { classAverages[domain] = null; return }
          const vals = (classSemGrades || []).filter((sg: any) => sg.domain === domain && !sg.is_na).map((sg: any) => sg.final_grade ?? sg.calculated_grade).filter((v: any) => v != null) as number[]
          classAverages[domain] = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length * 10) / 10 : null
        })
      }
      // Report cards additionally need previous-semester deltas
      if (isCard) {
        const typeOrder: Record<string, number> = { archive: 0, fall_mid: 1, fall_final: 2, fall: 2, spring_mid: 3, spring_final: 4, spring: 4 }
        const getYear = (s: any) => { const m = s.name?.match(/\d{4}/); return m ? parseInt(m[0]) : 2025 }
        const sorted = [...allSemesters].sort((a: any, b: any) => { const yd = getYear(a) - getYear(b); return yd !== 0 ? yd : (typeOrder[a.type] || 0) - (typeOrder[b.type] || 0) })
        const idx = sorted.findIndex((s: any) => s.id === semesterId)
        const prevSem = idx > 0 ? sorted[idx - 1] : null
        if (prevSem) {
          prevSemesterName = prevSem.name
          const { data: prevGrades } = await supabase.from('semester_grades').select('student_id, domain, final_grade, calculated_grade')
            .eq('semester_id', prevSem.id).in('student_id', studentIds)
          ;(prevGrades || []).forEach((sg: any) => {
            if (!DOMAINS.includes(sg.domain)) return
            if (!prevByStudent[sg.student_id]) prevByStudent[sg.student_id] = {}
            prevByStudent[sg.student_id][sg.domain] = sg.final_grade ?? sg.calculated_grade ?? null
          })
        }
      }

      const title = isCard ? 'Report Cards' : 'Progress Reports'
      const head = isCard
        ? `<!DOCTYPE html><html><head><title>${title} — ${cls} Grade ${grade}</title><style>${reportCardCss(true)}</style></head><body>`
        : `<!DOCTYPE html><html><head><title>${title} — ${cls} Grade ${grade}</title><style>${progressPrintCss()}</style></head><body>`
      let body = ''
      const entries: ProgressEntry[] = []

      const snapRows: SnapshotRow[] = []
      for (let i = 0; i < students.length; i++) {
        const student = students[i]
        const { data: myGrades } = await supabase.from('semester_grades').select('*')
          .eq('student_id', student.id).eq('semester_id', semesterId)
        const domainGrades: Record<string, number | null> = {}
        const domainNa: Record<string, boolean> = {}
        DOMAINS.forEach(dd => { domainGrades[dd] = null; domainNa[dd] = domainClassNa[dd] })
        ;(myGrades || []).forEach((sg: any) => {
          if (DOMAINS.includes(sg.domain)) {
            domainGrades[sg.domain] = sg.final_grade ?? sg.calculated_grade ?? null
            if (sg.is_na) domainNa[sg.domain] = true
          }
        })
        const scored = DOMAINS.filter(dd => !domainNa[dd] && domainGrades[dd] != null)
        const overallGrade = scored.length > 0 ? Math.round(scored.reduce((acc: number, dd) => acc + (domainGrades[dd] as number), 0) / scored.length * 10) / 10 : null
        const overallLetter = overallGrade != null ? getLetterGrade(overallGrade) : '—'

        // Each document has its own comment row: a progress report must not print the report card's.
        const { row: commentData } = await loadReportComment(student.id, semesterId, isCard ? 'report_card' : 'progress_report')
        const teacher = resolveStudentTeacher(teachers, student)

        const baseData = {
          domainGrades, domainNa, overallGrade, overallLetter, semesterName, classAverages, hideComparison: hideComparisonAll || !!commentData?.hide_comparison,
          commentSkipped: !!commentData?.is_skipped,
          teacherName: teacher?.name || currentTeacher?.name || '',
          teacherPhotoUrl: teacher?.photo_url || null,
          principalName: staff.principalName, principalNameKo: staff.principalNameKo, teamManager: staff.teamManager,
          semesterGrade: (myGrades || []).find((sg: any) => sg.grade)?.grade || student.grade,
          semesterClass: (myGrades || []).find((sg: any) => sg.english_class)?.english_class || student.english_class,
        }

        if (isCard) {
          const prevDomainGrades = prevByStudent[student.id] || null
          let prevOverall: number | null = null
          if (prevDomainGrades) {
            const ps = DOMAINS.filter(dd => prevDomainGrades[dd] != null)
            prevOverall = ps.length ? Math.round(ps.reduce((a, dd) => a + (prevDomainGrades[dd] as number), 0) / ps.length * 10) / 10 : null
          }
          const data = { ...baseData, classAverages, prevDomainGrades, prevOverall, prevSemesterName }
          body += reportCardHtml(student, data, commentData?.text || '', !!commentData?.is_skipped, hideComparisonAll || !!commentData?.hide_comparison)
        } else {
          const text = baseData.commentSkipped ? '' : (commentData?.text || '')
          entries.push({ name: student.english_name, size: progressSizeFor(text, baseData.commentSkipped), full: progressCardHtml(student, baseData, text, 'full'), half: progressCardHtml(student, baseData, text, 'half') })
          snapRows.push(...snapshotRows(student.id, semesterId, domainGrades, domainNa, currentTeacher?.id || null))
        }
        setProgress({ current: i + 1, total: students.length })
      }

      if (isCard) setPreviewHtml(head + body + reportCardShrinkScript(false) + '</body></html>')
      else { setProgressEntries(entries); setProgressHead(head); setPendingSnapshot(snapRows); setPreviewHtml(assembleProgress(entries, head, fullForAll)) }
      }
    } catch (err: any) {
      showToast(`Failed to generate reports: ${err?.message || 'unknown error'}`)
    } finally {
      setGenerating(false)
    }
  }

  const handlePrint = () => {
    const iframe = iframeRef.current
    if (!iframe || !iframe.contentWindow) return
    logActivity('printed', `${scope === 'grade' ? progress.total : students.length} ${kind === 'report_card' ? 'report cards' : 'progress reports'} · ${scope === 'grade' ? `whole Grade ${grade}` : cls}`)
    iframe.contentWindow.focus()
    iframe.contentWindow.print()
    if (kind === 'progress' && pendingSnapshot.length) saveProgressSnapshot(pendingSnapshot)
  }

  const handleClose = () => {
    setPreviewHtml(null)
    setProgress({ current: 0, total: 0 })
  }

  const isGrade = scope === 'grade'
  const buttonLabel = generating
    ? <><Loader2 size={14} className="animate-spin" /> Generating {progress.current}{progress.total ? ` of ${progress.total}` : ''}…</>
    : (isGrade
      ? <><Printer size={14} /> Print whole Grade {grade} (all classes)</>
      : <><Printer size={14} /> Print {students.length} {kind === 'report_card' ? (students.length === 1 ? 'report card' : 'report cards') : (students.length === 1 ? 'progress report' : 'progress reports')}</>)

  return (
    <>
      <button onClick={handleStart} disabled={generating || (!isGrade && students.length === 0)}
        className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-[length:calc(12px*var(--ts))] font-medium disabled:opacity-50 ${isGrade ? 'bg-accent text-white hover:bg-accent-hover' : 'bg-gold text-navy-dark hover:bg-gold-light'}`}>
        {buttonLabel}
      </button>

      {/* Generation progress overlay */}
      {generating && (
        <Overlay><div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center">
          <div className="bg-white rounded-xl shadow-xl p-6 w-[360px]">
            <div className="text-[length:calc(14px*var(--ts))] font-semibold text-navy mb-1">Generating {isGrade || kind === 'report_card' ? 'report cards' : 'progress reports'}…</div>
            <div className="text-[length:calc(12px*var(--ts))] text-text-secondary mb-3">Loading student {progress.current} of {progress.total}</div>
            <div className="w-full h-2 bg-surface-alt rounded-full overflow-hidden">
              <div className="h-full bg-navy transition-all" style={{ width: `${progress.total > 0 ? (progress.current / progress.total) * 100 : 0}%` }} />
            </div>
          </div>
        </div></Overlay>
      )}

      {/* Preview modal */}
      {previewHtml != null && !generating && (
        <Overlay><div className="overlay-sheet fixed inset-0 bg-black/50 z-50 flex flex-col">
          <div className="bg-white border-b border-border px-6 py-3 flex items-center justify-between flex-shrink-0">
            <div>
              <div className="text-[length:calc(14px*var(--ts))] font-semibold text-navy">Preview &middot; {isGrade ? `${progress.total} report cards · Grade ${grade}` : kind === 'report_card' ? `${students.length} report cards` : `${students.length} progress reports · ${summary.sheets} ${summary.sheets === 1 ? 'sheet' : 'sheets'} of A4`}</div>
              <div className="text-[length:calc(11.5px*var(--ts))] text-text-secondary mt-0.5 flex items-center gap-3 flex-wrap">
                <span>Choose <strong>Save as PDF</strong> as the destination in the print dialog to download the whole class as one file.</span>
                {!isGrade && kind !== 'report_card' && (
                  <>
                    <span>{summary.halfPages} half {summary.halfPages === 1 ? 'page' : 'pages'} · {summary.fullPages} full {summary.fullPages === 1 ? 'page' : 'pages'} · cut the half-page sheets along the dashed line</span>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none"><input type="checkbox" checked={fullForAll} onChange={e => { const v = e.target.checked; setFullForAll(v); setPreviewHtml(assembleProgress(progressEntries, progressHead, v)) }} /> Full pages for everyone</label>
                  </>
                )}
              </div>
            </div>
            <div className="flex gap-2">
              <button onClick={handleClose}
                className="px-4 py-1.5 rounded-lg text-[length:calc(12px*var(--ts))] font-medium border border-border text-text-secondary hover:bg-surface-alt">
                Cancel
              </button>
              <button onClick={handlePrint}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-[length:calc(12px*var(--ts))] font-medium bg-accent text-white hover:bg-accent-hover">
                <Printer size={14} /> Print / Save as PDF
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-hidden bg-[#f5f0eb]">
            <iframe ref={iframeRef} srcDoc={previewHtml} className="w-full h-full border-0" title="Progress reports preview" />
          </div>
        </div></Overlay>
      )}
    </>
  )
}

// ─── Progress Report ────────────────────────────────────────────────
function ProgressReport({ studentId, semesterId, semester, students, allSemesters, lang, selectedClass, canEdit = true }: {
  studentId: string; semesterId: string; semester: any; students: any[]; allSemesters: any[]; lang: LangKey; selectedClass: EnglishClass; canEdit?: boolean
}) {
  const { showToast, currentTeacher } = useApp()
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [comment, setComment] = useState('')
  const [commentSkipped, setCommentSkipped] = useState(false)
  const [hideComparison, setHideComparison] = useState(false)
  const [savingComment, setSavingComment] = useState(false)
  const [showRefPanel, setShowRefPanel] = useState(false)
  const [editingGrades, setEditingGrades] = useState(false)
  const [editGradeValues, setEditGradeValues] = useState<Record<string, string>>({})
  const [editNaValues, setEditNaValues] = useState<Record<string, boolean>>({})

  const loadReport = useCallback(async () => {
    setLoading(true)
    setEditingGrades(false)
    const student = students.find((s: any) => s.id === studentId)
    if (!student) { setLoading(false); return }
    const sem = allSemesters.find((s: any) => s.id === semesterId)
    if (!sem) { setLoading(false); return }

    // Sync calculated grades from assessments → semester_grades for active semesters (whole class)
    await syncSemesterGrades({ semesterId, semesterType: sem.type, englishClass: selectedClass, grade: Number(student.grade), students })

    // Read final grades from semester_grades
    const { data: myGrades } = await supabase.from('semester_grades').select('*')
      .eq('student_id', studentId).eq('semester_id', semesterId)
    const domainGrades: Record<string, number | null> = {}
    const domainStudentNa: Record<string, boolean> = {}
    DOMAINS.forEach(d => { domainGrades[d] = null; domainStudentNa[d] = false })
    ;(myGrades || []).forEach((sg: any) => {
      if (DOMAINS.includes(sg.domain)) {
        domainGrades[sg.domain] = sg.final_grade ?? sg.calculated_grade ?? null
        domainStudentNa[sg.domain] = !!sg.is_na
      }
    })

    // Class-level N/A settings — applied OR'd with student-level
    const domainClassNa = await loadClassNa(semesterId, student.english_class, Number(student.grade), 'progress_report')

    // Effective N/A (used for display + overall avg) is the OR of both
    const domainNa: Record<string, boolean> = {}
    DOMAINS.forEach(d => { domainNa[d] = domainStudentNa[d] || domainClassNa[d] })

    const scoredDomains = DOMAINS.filter(d => !domainNa[d] && domainGrades[d] != null)
    const overallGrade = scoredDomains.length > 0 ? Math.round(scoredDomains.reduce((a: number, d) => a + (domainGrades[d] as number), 0) / scoredDomains.length * 10) / 10 : null
    const overallLetter = overallGrade != null ? getLetterGrade(overallGrade) : '—'

    // Comment, teacher, plus extras for Student Reference panel
    const { row: commentData } = await loadReportComment(studentId, semesterId, 'progress_report')
    // Class averages per domain, for the graph's class marker.
    const { data: classSemGrades } = await supabase.from('semester_grades').select('domain, final_grade, calculated_grade, is_na').eq('semester_id', semesterId).in('student_id', students.map((x: any) => x.id))
    const classAverages: Record<string, number | null> = {}
    DOMAINS.forEach(dd => {
      if (domainClassNa[dd]) { classAverages[dd] = null; return }
      const vals = (classSemGrades || []).filter((sg: any) => sg.domain === dd && !sg.is_na).map((sg: any) => sg.final_grade ?? sg.calculated_grade).filter((v: any) => v != null) as number[]
      classAverages[dd] = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length * 10) / 10 : null
    })
    const teacher = resolveStudentTeacher(await loadTeachers(), student)
    const staff = await loadReportStaff()
    const [readingRes, ltScoreRes, attRes, behaviorRes, scaffoldRes, goalsRes] = await Promise.all([
      supabase.from('reading_assessments').select('*').eq('student_id', studentId).order('date', { ascending: false }).limit(1),
      supabase.from('level_test_scores').select('level_test_id, raw_scores, calculated_metrics').eq('student_id', studentId),
      supabase.from('attendance').select('status, date').eq('student_id', studentId),
      supabase.from('behavior_logs').select('id, date, type, note, behaviors, is_flagged').eq('student_id', studentId).order('date', { ascending: false }).limit(20),
      supabase.from('student_scaffolds').select('domain, scaffold_text, effectiveness').eq('student_id', studentId).eq('is_active', true),
      supabase.from('student_goals').select('goal_text, goal_type, completed_at').eq('student_id', studentId).eq('is_active', true),
    ])
    const attRecords = await withoutAwayDays((attRes.data || []) as { status: string; date: string }[], student?.grade ?? null)
    const attCounts = { present: 0, absent: 0, tardy: 0 }
    attRecords.forEach((r: any) => { if (r.status === 'present') attCounts.present++; else if (r.status === 'absent') attCounts.absent++; else if (r.status === 'tardy') attCounts.tardy++ })

    const ltScores = ltScoreRes.data || []
    let latestReading: any = readingRes.data?.[0] || null
    if (ltScores.length > 0) {
      const testIds = [...new Set(ltScores.map((s: any) => s.level_test_id))]
      const { data: ltTests } = await supabase.from('level_tests').select('id, created_at').in('id', testIds)
      const testDateMap: Record<string, string> = {}
      ltTests?.forEach((t: any) => { testDateMap[t.id] = t.created_at?.split('T')[0] || '' })
      ltScores.forEach((lt: any) => {
        const rec = levelTestToReadingRecord(lt, testDateMap[lt.level_test_id] || '', studentId)
        if (rec && (!latestReading || (rec.date || '') > (latestReading.date || ''))) latestReading = rec
      })
    }
    const behaviorLogs = behaviorRes.data || []

    setData({
      student, domainGrades, domainNa, domainStudentNa, domainClassNa, overallGrade, overallLetter,
      comment: commentData?.text || '',
      commentSkipped: !!commentData?.is_skipped,
      hideComparison: !!commentData?.hide_comparison, classAverages,
      teacherName: teacher?.name || currentTeacher?.name || '',
      teacherPhotoUrl: teacher?.photo_url || null,
      principalName: staff.principalName, principalNameKo: staff.principalNameKo, teamManager: staff.teamManager,
      semesterName: sem.name,
      semesterGrade: (myGrades || []).find((sg: any) => sg.grade)?.grade || student.grade,
      semesterClass: (myGrades || []).find((sg: any) => sg.english_class)?.english_class || student.english_class,
      latestReading,
      behaviorCount: behaviorLogs.length,
      behaviorLogs,
      totalAtt: attRecords.length,
      attCounts,
      scaffolds: scaffoldRes.data || [],
      goals: goalsRes.data || [],
    })
    setComment(commentData?.text || '')
    setCommentSkipped(!!commentData?.is_skipped)
    setHideComparison(!!commentData?.hide_comparison)
    setLoading(false)
  }, [studentId, semesterId, students, allSemesters, selectedClass, currentTeacher])

  useEffect(() => { loadReport() }, [loadReport])

  const saveComment = async (textOverride?: string): Promise<boolean> => {
    const text = (textOverride ?? comment).trim()
    setSavingComment(true)
    const { error } = await supabase.from('comments').upsert({
      student_id: studentId, semester_id: semesterId, report_type: 'progress_report', text,
      is_skipped: commentSkipped, hide_comparison: hideComparison,
      created_by: currentTeacher?.id || null, updated_at: new Date().toISOString(),
    }, { onConflict: 'student_id,semester_id,report_type' })
    setSavingComment(false)
    if (error) { showToast(`Error: ${error.message}`); return false }
    if (textOverride === undefined) { showToast(commentSkipped ? 'Comment skipped' : 'Comment saved'); logActivity('saved', `Progress report comment · ${data?.student?.english_name || ''}`) }
    setData((prev: any) => ({ ...prev, comment: text, commentSkipped }))
    return true
  }

  // Earlier versions: keep what is saved and what is in the box now, then put the version back and save it.
  const [historyOpen, setHistoryOpen] = useState(false)
  const putBackVersion = async (text: string) => {
    const ko = lang === 'ko'
    const saved = (data?.comment || '').trim()
    for (const t of Array.from(new Set([saved, comment.trim()]))) {
      if (!t) continue
      if (!(await keepBeforePutBack({ studentId, semesterId, reportType: 'progress_report', text: t, teacherId: currentTeacher?.id || null }))) {
        showToast(ko ? '지금 내용을 보관하지 못해 아무것도 바꾸지 않았습니다.' : 'Could not keep the current text, so nothing was changed.', { tone: 'error' }); return false
      }
    }
    setComment(text)
    if (!(await saveComment(text))) return false
    showToast(ko ? '이전 버전으로 되돌렸습니다. 바뀌기 전 내용은 이전 버전에 있습니다.' : 'Earlier version put back. The text it replaced is in Earlier versions.')
    logActivity('edited', `Progress report comment · earlier version put back · ${data?.student?.english_name || ''}`)
    return true
  }

  // The class comparison on this student's report. Saved on its own, like the report card's switch.
  const toggleHideComparison = async () => {
    const next = !hideComparison
    setHideComparison(next)
    const { error } = await supabase.from('comments').upsert({
      student_id: studentId, semester_id: semesterId, report_type: 'progress_report', hide_comparison: next,
      text: comment.trim(), is_skipped: commentSkipped, created_by: currentTeacher?.id || null, updated_at: new Date().toISOString(),
    }, { onConflict: 'student_id,semester_id,report_type' })
    if (error) { setHideComparison(!next); showToast(`Error: ${error.message}`); return }
    setData((prev: any) => ({ ...prev, hideComparison: next }))
  }

  if (loading) return <Loading kind="quiet" rows={5} />
  if (!data) return <div className="py-12 text-center text-text-tertiary">Could not load report data.</div>

  const d = data, s = d.student
  const ko = lang === 'ko'
  const commentText = commentSkipped ? '' : comment
  const size = progressSizeFor(commentText, commentSkipped)
  const printable = { ...d, hideComparison, commentSkipped }
  const cardHtml = progressCardHtml(s, printable, commentText, size)
  const chars = commentText.trim().length
  const startEditGrades = () => {
    const eg: Record<string, string> = {}
    const en: Record<string, boolean> = {}
    DOMAINS.forEach(dom => { eg[dom] = d.domainGrades[dom] != null ? String(d.domainGrades[dom]) : ''; en[dom] = !!d.domainStudentNa[dom] })
    setEditGradeValues(eg); setEditNaValues(en); setEditingGrades(true)
  }
  const tb = 'inline-flex items-center gap-1.5 h-8 px-3 rounded border border-rule-2 text-[length:calc(12.5px*var(--ts))] font-medium text-ink-2 hover:text-ink'

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-[length:calc(12.5px*var(--ts))] text-ink-2">
          {size === 'half'
            ? <>{ko ? '반 페이지로 인쇄됩니다 (A4 한 장에 두 명).' : 'Prints as a half page, two to an A4 sheet.'} <span className="text-ink-3">{commentSkipped ? (ko ? '코멘트 없음' : 'no comment') : chars ? `${chars} / ${HALF_COMMENT_MAX} ${ko ? '자' : 'characters'}` : (ko ? '아직 코멘트 없음' : 'no comment yet')}</span></>
            : <>{ko ? '전체 페이지로 인쇄됩니다: 코멘트가 반 페이지보다 깁니다.' : 'Prints as a full page: the comment is longer than a half page holds.'} <span className="text-ink-3">{chars} {ko ? '자' : 'characters'}</span></>}
        </p>
        <div className="flex items-center gap-2">
          {canEdit && !editingGrades && <button onClick={startEditGrades} className={tb}>{ko ? '성적 수정' : 'Edit grades'}</button>}
          <button onClick={() => setShowRefPanel(!showRefPanel)} className={`${tb} ${showRefPanel ? 'bg-ink text-paper border-ink hover:text-paper' : ''}`}><BarChart3 size={13} /> {ko ? '학생 참고 자료' : 'Student reference'}</button>
          <button onClick={() => printProgressReport(s, printable, commentText, snapshotRows(studentId, semesterId, d.domainGrades, d.domainNa, currentTeacher?.id || null))} className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded bg-navy text-white text-[length:calc(12.5px*var(--ts))] font-medium hover:bg-navy-dark"><Printer size={13} /> {ko ? '인쇄' : 'Print'}</button>
        </div>
      </div>

      {editingGrades && (
        <div className="rounded-xl border border-border overflow-hidden">
        <div className="bg-white px-7 py-5" style={{ borderBottom: '1px solid #C8CED8' }}>
          <div className="flex items-center justify-between mb-3.5">
            <div className="text-[length:calc(12px*var(--ts))] text-[#94a3b8] font-semibold">Domain performance</div>
            {!editingGrades ? (canEdit ? (
              <button onClick={() => {
                const eg: Record<string, string> = {}
                const en: Record<string, boolean> = {}
                DOMAINS.forEach(dom => {
                  eg[dom] = d.domainGrades[dom] != null ? String(d.domainGrades[dom]) : ''
                  en[dom] = !!d.domainStudentNa[dom]
                })
                setEditGradeValues(eg)
                setEditNaValues(en)
                setEditingGrades(true)
              }} className="inline-flex items-center gap-1 text-[length:calc(11.5px*var(--ts))] text-accent font-medium hover:underline cursor-pointer"><Pencil size={11} aria-hidden /> Edit grades</button>
            ) : null) : (
              <div className="flex items-center gap-2">
                <button onClick={() => setEditingGrades(false)} className="text-[length:calc(11.5px*var(--ts))] text-text-tertiary hover:text-bad">Cancel</button>
                <button onClick={async () => {
                  const student = students.find((st: any) => st.id === studentId)
                  for (const dom of DOMAINS) {
                    const isNa = !!editNaValues[dom]
                    const val = parseFloat(editGradeValues[dom])
                    if (isNa) {
                      // Mark N/A — preserve any existing grade in case teacher untoggles later
                      const row: any = {
                        student_id: studentId, semester_id: semesterId, domain: dom, is_na: true,
                        english_class: student?.english_class || selectedClass, grade: student?.grade,
                      }
                      if (!isNaN(val)) row.final_grade = val
                      await supabase.from('semester_grades').upsert(row, { onConflict: 'student_id,semester_id,domain' })
                    } else if (!isNaN(val)) {
                      await supabase.from('semester_grades').upsert({
                        student_id: studentId, semester_id: semesterId, domain: dom, final_grade: val, is_na: false,
                        english_class: student?.english_class || selectedClass, grade: student?.grade,
                      }, { onConflict: 'student_id,semester_id,domain' })
                    } else {
                      await supabase.from('semester_grades').delete().eq('student_id', studentId).eq('semester_id', semesterId).eq('domain', dom)
                    }
                  }
                  setEditingGrades(false)
                  showToast('Grades saved')
                  logActivity('saved', `Progress report grades edited by hand · ${student?.english_name || ''} · ${DOMAINS.filter(dom => !isNaN(parseFloat(editGradeValues[dom]))).map(dom => `${dom} ${editGradeValues[dom]}`).join(', ')}`)
                  loadReport()
                }} className="px-3 py-1 rounded-lg text-[length:calc(11.5px*var(--ts))] font-semibold bg-accent text-white hover:bg-accent-hover">Save</button>
              </div>
            )}
          </div>
          {editingGrades ? (
            <div className="grid grid-cols-5 gap-2.5">
              {DOMAINS.map((dom) => {
                const classNa = !!d.domainClassNa[dom]
                const isNa = classNa || !!editNaValues[dom]
                return (
                  <div key={dom} className={`rounded-xl border-[1.5px] ${isNa ? 'border-[#94a3b8] bg-[#f5f5f5]' : 'border-border bg-white'} p-3.5 text-center`}>
                    <div className="text-[length:calc(11.5px*var(--ts))] text-[#64748b] font-semibold mb-2">{DOMAIN_SHORT[dom]}</div>
                    {isNa ? (
                      <div className="text-[length:calc(18px*var(--ts))] font-bold text-[#94a3b8] py-2 leading-none">N/A</div>
                    ) : (
                      <>
                        <input type="number" min={0} max={100} step={0.1} value={editGradeValues[dom] || ''}
                          onChange={e => setEditGradeValues(prev => ({ ...prev, [dom]: e.target.value }))}
                          className="w-full text-center text-[length:calc(18px*var(--ts))] font-bold px-2 py-1.5 border border-border rounded-lg outline-none focus:border-navy"
                          placeholder="--" />
                        <div className="text-[length:calc(11.5px*var(--ts))] text-text-tertiary mt-1">%</div>
                      </>
                    )}
                    {classNa ? (
                      <div className="text-[length:calc(11.5px*var(--ts))] text-[#94a3b8] mt-2 leading-tight">Class N/A · change in Class overview</div>
                    ) : (
                      <button onClick={() => setEditNaValues(prev => ({ ...prev, [dom]: !prev[dom] }))}
                        className={`text-[length:calc(11.5px*var(--ts))] mt-2 px-2 py-0.5 rounded font-medium ${isNa ? 'bg-[#94a3b8] text-white hover:bg-[#64748b]' : 'bg-white text-text-secondary border border-border hover:bg-surface-alt'}`}>
                        {isNa ? 'Remove N/A' : 'Mark N/A'}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="grid grid-cols-5 gap-2.5">
              {DOMAINS.map((dom) => {
                if (d.domainNa[dom]) return (
                  <div key={dom} className="rounded-xl border border-border bg-[#f5f5f5] p-3.5 text-center flex flex-col justify-center" style={{ minHeight: 96 }}>
                    <div className="text-[length:calc(11.5px*var(--ts))] text-[#64748b] font-semibold">{DOMAIN_SHORT[dom]}</div>
                    <div className="text-[length:calc(20px*var(--ts))] font-bold text-[#94a3b8] mt-2 leading-none">N/A</div>
                    <div className="text-[length:calc(11.5px*var(--ts))] text-[#94a3b8] mt-1">Not assessed</div>
                  </div>
                )
                const v = d.domainGrades[dom]
                if (v == null) return (
                  <div key={dom} className="rounded-xl border border-border p-3.5 text-center flex flex-col justify-center" style={{ minHeight: 96 }}>
                    <div className="text-[length:calc(11.5px*var(--ts))] text-[#64748b] font-semibold">{DOMAIN_SHORT[dom]}</div>
                    <div className="text-[length:calc(22px*var(--ts))] font-bold text-[#94a3b8] mt-2 leading-none">—</div>
                  </div>
                )
                const g = getLetterGrade(v)
                return (
                  <div key={dom} className={`rounded-xl border-[1.5px] ${tileBgClass(v)} p-3.5 text-center flex flex-col justify-center`} style={{ minHeight: 96 }}>
                    <div className="text-[length:calc(11.5px*var(--ts))] text-[#64748b] font-semibold">{DOMAIN_SHORT[dom]}</div>
                    <div className="text-[length:calc(28px*var(--ts))] font-extrabold text-[#1e293b] mt-2 leading-none">{v.toFixed(1)}%</div>
                    <div className="text-[length:calc(15px*var(--ts))] font-bold mt-1" style={{ color: letterColor(g) }}>{g}</div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        </div>
      )}

          {showRefPanel && (
            <div className="print:hidden bg-[#f8f9fb] border border-[#d1d5db] rounded-xl p-4 mb-3.5">
              <div className="flex items-center justify-between mb-3">
                <p className="text-[length:calc(11.5px*var(--ts))] font-bold text-[#475569]">Student reference: all data at a glance</p>
                <button onClick={() => {
                  const lines = [
                    `${s.english_name} (${s.korean_name}) -- ${s.english_class} -- Grade ${s.grade}`,
                    `Semester: ${d.semesterName}`,
                    '',
                    'DOMAIN GRADES:',
                    ...DOMAINS.map(dom => `  ${DOMAIN_LONG[dom]}: ${d.domainNa[dom] ? 'N/A' : (d.domainGrades[dom] != null ? `${d.domainGrades[dom]!.toFixed(1)}% (${getLetterGrade(d.domainGrades[dom]!)})` : 'No grade')}`),
                    `  Overall: ${d.overallGrade != null ? `${d.overallGrade.toFixed(1)}% (${d.overallLetter})` : 'No grade'}`,
                    '',
                    'READING FLUENCY:',
                    `  CWPM: ${d.latestReading?.cwpm != null ? Math.round(d.latestReading.cwpm) : 'N/A'}`,
                    `  Lexile: ${d.latestReading?.reading_level || d.latestReading?.passage_level || 'N/A'}`,
                    `  Accuracy: ${d.latestReading?.accuracy_rate != null ? `${d.latestReading.accuracy_rate.toFixed(1)}%` : 'N/A'}`,
                    `  NAEP Fluency: ${d.latestReading?.naep_fluency ? `Level ${d.latestReading.naep_fluency}` : 'N/A'}`,
                    '',
                    `ATTENDANCE: ${d.totalAtt > 0 ? `${Math.round((d.attCounts.present / d.totalAtt) * 100)}% (${d.attCounts.present}P/${d.attCounts.absent}A/${d.attCounts.tardy}T)` : 'N/A'}`,
                    `BEHAVIOR LOGS: ${d.behaviorCount} entries`,
                    ...(d.scaffolds?.length ? ['', 'SCAFFOLDS:', ...d.scaffolds.map((sc: any) => `  [${sc.domain}] ${sc.scaffold_text}${sc.effectiveness ? ` (${sc.effectiveness})` : ''}`)] : []),
                    ...(d.goals?.length ? ['', 'GOALS:', ...d.goals.map((g: any) => `  ${g.completed_at ? '[done]' : '[ ]'} [${g.goal_type}] ${g.goal_text}`)] : []),
                  ]
                  navigator.clipboard.writeText(lines.join('\n'))
                  showToast('Copied to clipboard')
                }} className="px-2.5 py-1 rounded-lg text-[length:calc(11.5px*var(--ts))] font-medium bg-white border border-[#d1d5db] text-[#475569] hover:bg-[#f1f5f9]">
                  Copy to clipboard
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 mb-3">
                <div className="bg-white rounded-lg border border-[#e2e8f0] p-3">
                  <p className="text-[length:calc(12px*var(--ts))] text-[#94a3b8] font-semibold mb-2">Domain grades</p>
                  {DOMAINS.map(dom => {
                    const isNa = !!d.domainNa[dom]
                    const v = d.domainGrades[dom]
                    return (
                      <div key={dom} className="flex items-center justify-between py-0.5">
                        <span className="text-[length:calc(11.5px*var(--ts))] text-[#64748b]">{DOMAIN_LONG[dom]}</span>
                        <span className="text-[length:calc(11.5px*var(--ts))] font-bold" style={{ color: isNa ? '#94a3b8' : (v != null ? letterColor(getLetterGrade(v)) : '#94a3b8') }}>
                          {isNa ? 'N/A' : (v != null ? `${v.toFixed(1)}% (${getLetterGrade(v)})` : '--')}
                        </span>
                      </div>
                    )
                  })}
                  <div className="border-t border-[#e2e8f0] mt-1 pt-1 flex items-center justify-between">
                    <span className="text-[length:calc(11.5px*var(--ts))] font-semibold text-navy">Overall</span>
                    <span className="text-[length:calc(11.5px*var(--ts))] font-bold text-navy">{d.overallGrade != null ? `${d.overallGrade.toFixed(1)}% (${d.overallLetter})` : '--'}</span>
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="bg-white rounded-lg border border-[#e2e8f0] p-3">
                    <p className="text-[length:calc(12px*var(--ts))] text-[#94a3b8] font-semibold mb-1">Reading fluency</p>
                    <div className="flex gap-4">
                      <div><p className="text-[length:calc(11.5px*var(--ts))] text-[#94a3b8]">CWPM</p><p className="text-[length:calc(14px*var(--ts))] font-bold text-navy">{d.latestReading?.cwpm != null ? Math.round(d.latestReading.cwpm) : '--'}</p></div>
                      <div><p className="text-[length:calc(11.5px*var(--ts))] text-[#94a3b8]">Lexile</p><p className="text-[length:calc(14px*var(--ts))] font-bold text-navy">{d.latestReading?.reading_level || d.latestReading?.passage_level || '--'}</p></div>
                      <div><p className="text-[length:calc(11.5px*var(--ts))] text-[#94a3b8]">Acc.</p><p className="text-[length:calc(14px*var(--ts))] font-bold text-navy">{d.latestReading?.accuracy_rate != null ? `${d.latestReading.accuracy_rate.toFixed(1)}%` : '--'}</p></div>
                      <div><p className="text-[length:calc(11.5px*var(--ts))] text-[#94a3b8]">NAEP</p><p className="text-[length:calc(14px*var(--ts))] font-bold text-navy">{d.latestReading?.naep_fluency ? `L${d.latestReading.naep_fluency}` : '--'}</p></div>
                    </div>
                  </div>
                  <div className="bg-white rounded-lg border border-[#e2e8f0] p-3">
                    <p className="text-[length:calc(12px*var(--ts))] text-[#94a3b8] font-semibold mb-1">Attendance / behavior</p>
                    <div className="flex gap-4">
                      <div><p className="text-[length:calc(11.5px*var(--ts))] text-[#94a3b8]">Attendance</p><p className="text-[length:calc(12px*var(--ts))] font-bold text-navy">{d.totalAtt > 0 ? `${Math.round((d.attCounts.present / d.totalAtt) * 100)}%` : '--'}</p></div>
                      <div><p className="text-[length:calc(11.5px*var(--ts))] text-[#94a3b8]">Behavior logs</p><p className="text-[length:calc(12px*var(--ts))] font-bold text-navy">{d.behaviorCount}</p></div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="mb-2"><BehaviorLogsPanel logs={d.behaviorLogs} /></div>

              {d.scaffolds && d.scaffolds.length > 0 && (
                <div className="bg-white rounded-lg border border-[#e2e8f0] p-3 mb-2">
                  <p className="text-[length:calc(12px*var(--ts))] text-[#94a3b8] font-semibold mb-1.5">Active scaffolds ({d.scaffolds.length})</p>
                  <div className="flex flex-wrap gap-1">
                    {d.scaffolds.map((sc: any, i: number) => (
                      <span key={i} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-info-soft border border-info/30 text-[length:calc(11.5px*var(--ts))] text-info">
                        <span className="font-bold text-[length:calc(12px*var(--ts))]">{sc.domain}</span> {sc.scaffold_text}
                        {sc.effectiveness === 'working' && <Check size={11} aria-label="Working" className="text-good" />}
                        {sc.effectiveness === 'not_working' && <X size={11} aria-label="Not working" className="text-bad" />}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {d.goals && d.goals.length > 0 && (
                <div className="bg-white rounded-lg border border-[#e2e8f0] p-3">
                  <p className="text-[length:calc(12px*var(--ts))] text-[#94a3b8] font-semibold mb-1.5">Student goals ({d.goals.length})</p>
                  <div className="space-y-0.5">
                    {d.goals.map((g: any, i: number) => (
                      <div key={i} className="flex items-center gap-1.5 text-[length:calc(11.5px*var(--ts))]">
                        <span>{g.completed_at ? '[done]' : '[ ]'}</span>
                        <span className={g.completed_at ? 'line-through text-text-tertiary' : 'text-[#475569]'}>{g.goal_text}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}


      {/* The page as it prints: the same HTML the print window gets, at print size. */}
      <div className="mx-auto overflow-hidden bg-white border border-rule-2 shadow-sm" style={{ width: 733, height: size === 'half' ? 529 : 1058 }} dangerouslySetInnerHTML={{ __html: cardHtml }} />

      <div className="rounded-xl border border-border bg-surface p-5 space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <p className="text-[length:calc(12px*var(--ts))] text-[#94a3b8] font-semibold">Progress report comment</p>
            <p className="text-[length:calc(13.5px*var(--ts))] font-semibold text-ink">{d.teacherName} <span className="font-normal text-ink-3">· {s.english_class} class</span></p>
          </div>
          {canEdit ? (
            <div className="flex items-center gap-4 flex-wrap">
              <label className="flex items-center gap-2 text-[length:calc(11.5px*var(--ts))] text-text-secondary cursor-pointer select-none">
                <input type="checkbox" checked={commentSkipped} onChange={(e: any) => setCommentSkipped(e.target.checked)} />
                {ko ? '이 학생은 코멘트 없음' : 'Skip comment for this student'}
              </label>
              <label className="flex items-center gap-2 text-[length:calc(11.5px*var(--ts))] text-text-secondary cursor-pointer select-none" title={ko ? '이 학생의 표에서 막대와 반 평균을 뺍니다' : 'Drop the bars and class averages from this student\'s table'}>
                <input type="checkbox" checked={hideComparison} onChange={toggleHideComparison} />
                {ko ? '이 학생은 반 비교 숨기기' : 'Hide the class comparison for this student'}
              </label>
            </div>
          ) : (
            <span className="flex items-center gap-1.5 text-[length:calc(11.5px*var(--ts))] text-ink-3 italic"><Lock size={11} /> {ko ? `읽기 전용: ${selectedClass} 반 교사만 수정할 수 있습니다.` : `Read-only: only ${selectedClass}'s teacher can edit this comment.`}</span>
          )}
        </div>
        <textarea value={comment} onChange={(e: any) => setComment(e.target.value)} rows={6}
          disabled={commentSkipped || !canEdit}
          placeholder={!canEdit ? (ko ? '읽기 전용' : "Read-only — only this class's teacher can edit the comment.") : (commentSkipped ? (ko ? '건너뜀: 위 체크를 해제하면 쓸 수 있습니다.' : 'Skipped. Untick above to write one.') : (ko ? '이 학생의 중간 보고서 코멘트…' : "This student's progress report comment…"))}
          className={`w-full px-4 py-3 border border-rule-2 rounded-lg text-[length:calc(13.5px*var(--ts))] outline-none focus:border-navy resize-y leading-relaxed ${(commentSkipped || !canEdit) ? 'bg-paper-2 text-ink-3 cursor-not-allowed' : 'bg-white'}`} />
        {canEdit && (
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className="text-[length:calc(11.5px*var(--ts))] text-ink-3">{commentSkipped ? (ko ? '인쇄본에 코멘트 칸이 없습니다.' : 'No comment on the printed report.') : chars > HALF_COMMENT_MAX ? (ko ? '반 페이지보다 깁니다: 이 학생은 전체 페이지로 인쇄됩니다.' : 'Longer than a half page holds, so this student prints on a full page.') : (ko ? `${HALF_COMMENT_MAX}자까지 반 페이지에 들어갑니다.` : `Up to ${HALF_COMMENT_MAX} characters fit on a half page.`)}</span>
            <div className="flex items-center gap-4">
              <EarlierVersionsButton open={historyOpen} onToggle={() => setHistoryOpen(o => !o)} ko={ko} />
              <button onClick={() => saveComment()} disabled={savingComment} className="px-4 py-1.5 rounded-lg text-[length:calc(12px*var(--ts))] font-medium bg-accent text-white hover:bg-accent-hover disabled:opacity-40">{savingComment ? (ko ? '저장 중…' : 'Saving…') : (ko ? '코멘트 저장' : 'Save comment')}</button>
            </div>
          </div>
        )}
        {canEdit && historyOpen && (
          <CommentHistory studentId={studentId} semesterId={semesterId} reportType="progress_report" current={comment} canEdit={canEdit} onPutBack={putBackVersion} ko={ko} />
        )}
      </div>
    </div>
  )
}

// ─── Review & Approval Workflow ─────────────────────────────────────

// Approval is admin-only. The legacy partner_* columns still exist in the
// report_card_reviews table but are no longer read or written by the app.
interface ReviewStatus {
  student_id: string
  semester_id: string
  admin_approved: boolean
  admin_approved_at: string | null
  notes: string
  reviewer_note?: string | null
  reviewer_note_by?: string | null
  reviewer_note_at?: string | null
  reviewer_note_ack?: boolean | null
}

// ─── Bulk Comments (write a whole class at once) ─────────────────────

// Textarea that grows to fit its content so the whole comment is visible at once.
function AutoGrowTextarea({ value, onChange, disabled, placeholder, className }: {
  value: string; onChange: (v: string) => void; disabled?: boolean; placeholder?: string; className?: string
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const resize = useCallback(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.max(el.scrollHeight, 64)}px`
  }, [])
  useEffect(() => { resize() }, [value, resize])
  return (
    <textarea ref={ref} value={value} disabled={disabled} placeholder={placeholder}
      onChange={e => onChange(e.target.value)} rows={2} style={{ overflow: 'hidden' }}
      className={className} />
  )
}

function BulkComments({ students, semesterId, selectedClass, selectedGrade, canEdit, initialType = 'report_card', lang = 'en' }: {
  students: any[]; semesterId: string; selectedClass: EnglishClass; selectedGrade: Grade; canEdit: boolean; initialType?: ReportDocument; lang?: LangKey
}) {
  const { showToast, currentTeacher, confirmDialog } = useApp()
  // Which document these comments belong to. Opens on the one being written
  // now and follows it until the teacher picks the other one themselves.
  const [docType, setDocType] = useState<ReportDocument>(initialType)
  const touched = useRef(false)
  useEffect(() => { if (!touched.current) setDocType(initialType) }, [initialType])
  const docLabel = REPORT_DOCUMENT_LABEL[docType][lang === 'ko' ? 'ko' : 'en']
  const [rows, setRows] = useState<Record<string, { text: string; skipped: boolean; dirty: boolean }>>({})
  const [overall, setOverall] = useState<Record<string, { pct: number | null; letter: string }>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    ;(async () => {
      setLoading(true)
      const ids = students.map(s => s.id)
      const [comRes, grRes] = await Promise.all([
        supabase.from('comments').select('student_id, text, is_skipped').eq('semester_id', semesterId).eq('report_type', docType).in('student_id', ids),
        supabase.from('semester_grades').select('student_id, domain, final_grade, calculated_grade, is_na').eq('semester_id', semesterId).in('student_id', ids),
      ])
      const rmap: Record<string, { text: string; skipped: boolean; dirty: boolean }> = {}
      ids.forEach(id => { rmap[id] = { text: '', skipped: false, dirty: false } })
      ;(comRes.data || []).forEach((c: any) => { rmap[c.student_id] = { text: c.text || '', skipped: !!c.is_skipped, dirty: false } })
      setRows(rmap)
      const dmap: Record<string, number[]> = {}
      ;(grRes.data || []).forEach((sg: any) => {
        if (!DOMAINS.includes(sg.domain) || sg.is_na) return
        const v = sg.final_grade ?? sg.calculated_grade
        if (v == null) return
        if (!dmap[sg.student_id]) dmap[sg.student_id] = []
        dmap[sg.student_id].push(v)
      })
      const omap: Record<string, { pct: number | null; letter: string }> = {}
      ids.forEach(id => {
        const vals = dmap[id] || []
        const pct = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length * 10) / 10 : null
        omap[id] = { pct, letter: pct != null ? getLetterGrade(pct) : '—' }
      })
      setOverall(omap)
      setLoading(false)
    })()
  }, [semesterId, students, docType])

  const setText = (id: string, text: string) => setRows(prev => ({ ...prev, [id]: { ...prev[id], text, dirty: true } }))
  const toggleSkip = (id: string) => setRows(prev => ({ ...prev, [id]: { ...prev[id], skipped: !prev[id].skipped, dirty: true } }))
  const dirtyIds = Object.keys(rows).filter(id => rows[id]?.dirty)
  // Leaving the page with comments typed but not saved asks first (lib/unsaved.ts).
  useUnsaved(dirtyIds.length > 0)

  const switchDoc = async (next: ReportDocument) => {
    if (next === docType) return
    if (dirtyIds.length) {
      const ok = await confirmDialog({ title: 'Unsaved comments', message: `${dirtyIds.length} unsaved ${dirtyIds.length === 1 ? 'comment' : 'comments'} will be lost if you switch now.`, danger: true, confirmLabel: 'Switch anyway', cancelLabel: 'Stay' })
      if (!ok) return
    }
    touched.current = true
    setDocType(next)
  }

  const saveAll = async () => {
    if (!dirtyIds.length) return
    setSaving(true)
    const failed: string[] = []
    for (const id of dirtyIds) {
      const r = rows[id]
      const { error } = await supabase.from('comments').upsert({
        student_id: id, semester_id: semesterId, report_type: docType,
        text: r.text.trim(), is_skipped: r.skipped,
        created_by: currentTeacher?.id || null, updated_at: new Date().toISOString(),
      }, { onConflict: 'student_id,semester_id,report_type' })
      // A failed comment stays dirty with its text in the box, so Retry sends it again.
      if (error) failed.push(students.find((s: any) => s.id === id)?.english_name || id)
      else setRows(prev => ({ ...prev, [id]: { ...prev[id], dirty: false } }))
    }
    setSaving(false)
    if (failed.length) showToast(notSavedMessage(failed, lang === 'ko', { en: 'comments', ko: '코멘트' }), { tone: 'error', action: { label: retryLabel(lang === 'ko'), onClick: () => { saveAll() } } })
    else showToast(`Saved ${dirtyIds.length} comment${dirtyIds.length === 1 ? '' : 's'}`)
    logActivity('saved', `${docLabel} comments · ${selectedClass} · Grade ${selectedGrade} · ${dirtyIds.map(id => students.find((s: any) => s.id === id)?.english_name).filter(Boolean).join(', ').slice(0, 120)}`, { key: `comments:${docType}:${selectedClass}:${selectedGrade}` })
  }

  if (loading) return <Loading kind="quiet" rows={5} />

  return (
    <div className="space-y-4">
      <div className="bg-surface border border-border rounded-xl p-5 flex items-center justify-between">
        <div>
          <h3 className="font-display text-lg font-semibold text-navy">Class comments</h3>
          <p className="text-[length:calc(12px*var(--ts))] text-text-secondary">{selectedClass} · Grade {selectedGrade} · {students.length} students</p>
          <div className="flex items-center gap-2 mt-2.5 flex-wrap">
            <div className="flex gap-1">
              {(['progress_report', 'report_card'] as ReportDocument[]).map(d => (
                <button key={d} onClick={() => switchDoc(d)} className={`px-2.5 h-7 rounded-full border text-[length:calc(12px*var(--ts))] font-medium ${docType === d ? 'bg-ink text-paper border-ink' : 'bg-surface text-ink-2 border-rule-2 hover:border-ink-3'}`}>{REPORT_DOCUMENT_LABEL[d][lang === 'ko' ? 'ko' : 'en']}</button>
              ))}
            </div>
            <span className="text-[length:calc(11.5px*var(--ts))] text-ink-3">{lang === 'ko' ? `여기에 쓴 코멘트는 ${docLabel}에 실립니다. 학생마다 문서별로 코멘트가 따로 있습니다.` : `Comments written here go on the ${docLabel.toLowerCase()}. Each student has one comment per document.`}</span>
          </div>
        </div>
        {canEdit ? (
          <div className="flex items-center gap-3">
            {dirtyIds.length > 0 && <span className="text-[length:calc(11.5px*var(--ts))] text-warn font-medium">{dirtyIds.length} unsaved</span>}
            <button onClick={saveAll} disabled={saving || dirtyIds.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-[length:calc(12px*var(--ts))] font-medium bg-accent text-white hover:bg-accent-hover disabled:opacity-40">
              <Save size={14} /> {saving ? 'Saving…' : 'Save all'}
            </button>
          </div>
        ) : (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[length:calc(11.5px*var(--ts))] font-medium bg-warn-soft text-warn border border-warn/30"><Lock size={12} /> Read-only</span>
        )}
      </div>

      <div className="space-y-3">
        {students.map(student => {
          const r = rows[student.id] || { text: '', skipped: false, dirty: false }
          const o = overall[student.id] || { pct: null, letter: '—' }
          return (
            <div key={student.id} className={`bg-surface border rounded-xl p-4 ${r.dirty ? 'border-warn/40' : 'border-border'}`}>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-baseline gap-2">
                  <span className="text-[length:calc(14px*var(--ts))] font-semibold text-navy">{student.english_name}</span>
                  <span className="text-[length:calc(12px*var(--ts))] text-text-tertiary">{student.korean_name}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-[length:calc(12px*var(--ts))] text-text-secondary">Overall: <strong className="text-navy">{o.pct != null ? `${o.pct.toFixed(1)}% (${o.letter})` : 'N/A'}</strong></span>
                  {canEdit && (
                    <label className="flex items-center gap-1.5 text-[length:calc(11.5px*var(--ts))] text-text-secondary cursor-pointer select-none">
                      <input type="checkbox" checked={r.skipped} onChange={() => toggleSkip(student.id)} /> Skip
                    </label>
                  )}
                </div>
              </div>
              <AutoGrowTextarea value={r.text} onChange={(v) => setText(student.id, v)}
                disabled={!canEdit || r.skipped}
                placeholder={r.skipped ? 'Skipped — unskip to write a comment.' : `Write this student's ${docLabel.toLowerCase()} comment…`}
                className={`w-full px-3 py-2 border border-border rounded-lg text-[length:calc(13px*var(--ts))] outline-none focus:border-navy resize-none leading-relaxed ${(!canEdit || r.skipped) ? 'bg-[#f5f5f5] text-text-tertiary cursor-not-allowed' : 'bg-white'}`} />
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ─── Review & Approve ────────────────────────────────────────────────

function ReviewApproval({ students, semesterId, selectedClass, selectedGrade, isOwnClass = false }: {
  students: any[]; semesterId: string; selectedClass: EnglishClass; selectedGrade: Grade; isOwnClass?: boolean
}) {
  const { showToast, currentTeacher, language } = useApp()
  const ko = language === 'ko'
  const isAdmin = currentTeacher?.role === 'admin' || currentTeacher?.is_head_teacher
  // Approval is admin-only. Teachers viewing another class can still leave feedback; you don't review your own.
  const canLeaveFeedback = !isOwnClass
  const [reviews, setReviews] = useState<Record<string, ReviewStatus>>({})
  const [comments, setComments] = useState<Record<string, { text: string; draft_source: string | null; is_skipped: boolean }>>({})
  const [grades, setGrades] = useState<Record<string, { domains: Record<string, number | null>; overall: number | null; letter: string }>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState<string | null>(null)
  // Cards approved in this sitting: their stamp comes down once.
  const [justApproved, setJustApproved] = useState<Set<string>>(new Set())
  const [expanded, setExpanded] = useState<string | null>(null)
  const [noteDraft, setNoteDraft] = useState<Record<string, string>>({})

  useEffect(() => {
    ;(async () => {
      setLoading(true)
      const ids = students.map(s => s.id)
      const blankGrades = () => ({ domains: Object.fromEntries(DOMAINS.map(dm => [dm, null])) as Record<string, number | null>, overall: null as number | null, letter: '—' })
      try {
        const [revRes, comRes, grRes] = await Promise.all([
          supabase.from('report_card_reviews').select('*').eq('semester_id', semesterId).in('student_id', ids),
          supabase.from('comments').select('student_id, text, draft_source, is_skipped').eq('semester_id', semesterId).eq('report_type', 'report_card').in('student_id', ids),
          supabase.from('semester_grades').select('student_id, domain, final_grade, calculated_grade, is_na').eq('semester_id', semesterId).in('student_id', ids),
        ])
        const rmap: Record<string, ReviewStatus> = {}
        revRes.data?.forEach((r: any) => { rmap[r.student_id] = r })
        setReviews(rmap)
        const cmap: Record<string, { text: string; draft_source: string | null; is_skipped: boolean }> = {}
        comRes.data?.forEach((c: any) => { cmap[c.student_id] = { text: c.text || '', draft_source: c.draft_source || null, is_skipped: !!c.is_skipped } })
        setComments(cmap)
        const gmap: Record<string, ReturnType<typeof blankGrades>> = {}
        ids.forEach(id => { gmap[id] = blankGrades() })
        ;(grRes.data || []).forEach((sg: any) => {
          if (!DOMAINS.includes(sg.domain) || !gmap[sg.student_id]) return
          gmap[sg.student_id].domains[sg.domain] = sg.is_na ? null : (sg.final_grade ?? sg.calculated_grade ?? null)
        })
        Object.values(gmap).forEach((g) => {
          const vals = DOMAINS.map(dm => g.domains[dm]).filter((v): v is number => v != null)
          g.overall = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length * 10) / 10 : null
          g.letter = g.overall != null ? getLetterGrade(g.overall) : '—'
        })
        setGrades(gmap)
      } catch { /* table may not exist yet */ }
      setLoading(false)
    })()
  }, [semesterId, students])

  const toggleApproval = async (studentId: string) => {
    if (!isAdmin) return
    setSaving(studentId)
    const existing = reviews[studentId]
    const newVal = !(existing?.admin_approved)
    const row: any = {
      student_id: studentId, semester_id: semesterId,
      admin_approved: newVal,
      admin_approved_at: newVal ? new Date().toISOString() : null,
    }
    const { data, error } = await supabase.from('report_card_reviews').upsert(row, {
      onConflict: 'student_id,semester_id'
    }).select().single()
    if (error) {
      showToast(error.message?.includes('404') || error.code === '42P01' ? partNeedsUpdate({ en: 'Report card review', ko: '성적표 검토' }, { en: 'report card reviews', ko: '성적표 검토' }, false) : `Error: ${error.message}`, { tone: 'error' })
    } else {
      setReviews(prev => ({ ...prev, [studentId]: { ...prev[studentId], ...data } }))
      setJustApproved(prev => { const n = new Set(prev); if (newVal) n.add(studentId); else n.delete(studentId); return n })
      logActivity('edited', `Report card ${newVal ? 'approved' : 'approval removed'} · ${students.find((s: any) => s.id === studentId)?.english_name || ''} · ${selectedClass} · Grade ${selectedGrade}`)
      showToast(newVal ? 'Approved' : 'Approval removed')
    }
    setSaving(null)
  }

  const approveAll = async () => {
    if (!isAdmin) return
    setSaving('all')
    const failed: string[] = []
    for (const s of students) {
      const existing = reviews[s.id]
      if (existing?.admin_approved) continue // already approved
      const row: any = {
        student_id: s.id, semester_id: semesterId,
        admin_approved: true,
        admin_approved_at: new Date().toISOString(),
      }
      const { error } = await supabase.from('report_card_reviews').upsert(row, { onConflict: 'student_id,semester_id' }).select().single()
      if (!error) {
        setReviews(prev => ({ ...prev, [s.id]: { ...prev[s.id], ...row } }))
        setJustApproved(prev => new Set(prev).add(s.id))
      } else failed.push(s.english_name || s.korean_name)
    }
    setSaving(null)
    logActivity('edited', `Report cards approved · ${selectedClass} · Grade ${selectedGrade} · all ${students.length} students`)
    // Approved cards are already marked; Retry runs this again, which skips them.
    if (failed.length) showToast(notSavedMessage(failed, ko, { en: 'approvals', ko: '승인' }), { tone: 'error', action: { label: retryLabel(ko), onClick: () => { approveAllRef.current() } } })
    else showToast(ko ? `${students.length}명 모두 승인됨` : `All ${students.length} students approved`)
  }
  const approveAllRef = useRef(approveAll)
  approveAllRef.current = approveAll

  // Save a single reviewer note per student; flags it back to the teacher (ack reset)
  const saveNote = async (studentId: string) => {
    setSaving(studentId)
    const text = (noteDraft[studentId] ?? reviews[studentId]?.reviewer_note ?? '').trim()
    const row: any = {
      student_id: studentId, semester_id: semesterId,
      reviewer_note: text || null,
      reviewer_note_by: text ? currentTeacher?.id : null,
      reviewer_note_at: text ? new Date().toISOString() : null,
      reviewer_note_ack: false,
    }
    const { data, error } = await supabase.from('report_card_reviews').upsert(row, { onConflict: 'student_id,semester_id' }).select().single()
    if (error) {
      showToast(error.code === '42P01' || error.message?.includes('reviewer_note') ? partNeedsUpdate({ en: 'A note to the teacher', ko: '교사에게 남기는 메모' }, { en: 'reviewer note', ko: '검토 메모' }, false) : `Error: ${error.message}`, { tone: 'error' })
    } else {
      setReviews(prev => ({ ...prev, [studentId]: { ...prev[studentId], ...data } }))
      logActivity('edited', `Reviewer note ${text ? 'left for the teacher' : 'cleared'} · ${students.find((s: any) => s.id === studentId)?.english_name || ''}${text ? ` · ${text.slice(0, 80)}` : ''}`)
      showToast(text ? 'Feedback saved & flagged for the teacher' : 'Feedback cleared')
    }
    setSaving(null)
  }

  // Quality flag for a student's comment, or null when it looks complete
  const commentFlag = (studentId: string): { label: string; cls: string } | null => {
    const c = comments[studentId]
    if (c?.is_skipped) return { label: 'Skipped', cls: 'bg-paper-2 text-ink-3 border-rule' }
    const t = (c?.text || '').trim()
    if (!t) return { label: 'No comment', cls: 'bg-bad-soft text-bad border-bad/30' }
    if (t.length < 40) return { label: 'Very short', cls: 'bg-warn-soft text-warn border-warn/30' }
    if (c?.draft_source === 'ai') return { label: 'AI draft', cls: 'bg-warn-soft text-warn border-warn/30' }
    return null
  }

  // Print all class comments (with grade summary) to a single PDF sheet
  const downloadComments = () => {
    const td = 'border:1px solid #e2e8f0;padding:3px 6px;text-align:center'
    const rowsHtml = students.map(st => {
      const c = comments[st.id]; const g = grades[st.id]; const rv = reviews[st.id]
      const text = c?.is_skipped ? '(Comment skipped for this student)' : (c?.text?.trim() || '(No comment entered)')
      const head = DOMAINS.map(dm => `<th style="${td};background:#f1f5f9;font-weight:600;color:#475569">${DOMAIN_SHORT[dm]}</th>`).join('')
      const cells = DOMAINS.map(dm => { const v = g?.domains?.[dm]; return `<td style="${td}">${v != null ? `${v.toFixed(1)}% ${getLetterGrade(v)}` : 'N/A'}</td>` }).join('')
      return `<div style="page-break-inside:avoid;border:1px solid #d8d8d8;border-radius:8px;padding:14px 16px;margin-bottom:12px">
        <div style="display:flex;justify-content:space-between;align-items:baseline;border-bottom:1px solid #eee;padding-bottom:6px;margin-bottom:8px">
          <div style="font-size:14px;font-weight:700">${st.english_name} <span style="font-weight:400;color:#666">${st.korean_name || ''}</span></div>
          <div style="font-size:12px;color:#444">Overall: <strong>${g?.overall != null ? `${g.overall.toFixed(1)}% (${g.letter})` : 'N/A'}</strong></div>
        </div>
        <table style="width:100%;border-collapse:collapse;font-size:10px;margin-bottom:8px"><tr>${head}</tr><tr>${cells}</tr></table>
        <div style="font-size:12px;line-height:1.6;white-space:pre-wrap;color:#222">${text}</div>
        ${rv?.reviewer_note ? `<div style="margin-top:8px;background:#fff7ed;border:1px solid #fed7aa;border-radius:6px;padding:8px 10px;font-size:11px;color:#9a3412"><strong>Reviewer note:</strong> ${rv.reviewer_note}</div>` : ''}
      </div>`
    }).join('')
    const w = window.open('', '_blank'); if (!w) return
    w.document.write(`<html><head><title>Class Comments — ${selectedClass} Grade ${selectedGrade}</title>
      <style>body{font-family:'Segoe UI',Arial,sans-serif;padding:24px;color:#222}h1{font-size:18px;margin:0 0 2px}@media print{@page{margin:12mm}}</style></head>
      <body><h1>Class Comments — ${selectedClass} · Grade ${selectedGrade}</h1>
      <div style="font-size:12px;color:#666;margin-bottom:16px">${students.length} students</div>
      ${rowsHtml}</body></html>`)
    w.document.close(); w.print()
  }

  if (loading) return <Loading rows={5} />

  const adminCount = students.filter(s => reviews[s.id]?.admin_approved).length
  const flaggedCount = students.filter(s => reviews[s.id]?.reviewer_note && !reviews[s.id]?.reviewer_note_ack).length

  return (
    <div className="space-y-4">
      {/* Summary bar */}
      <div className="bg-surface border border-border rounded-xl p-5">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="font-display text-lg font-semibold text-navy">Report card review</h3>
            <p className="text-[length:calc(12px*var(--ts))] text-text-secondary">{selectedClass} -- Grade {selectedGrade} -- {students.length} students</p>
          </div>
          <div className="flex gap-4 text-center">
            <div>
              <p className="text-[length:calc(22px*var(--ts))] font-bold text-good">{adminCount}/{students.length}</p>
              <p className="text-[length:calc(12px*var(--ts))] text-ink-2">Admin approved · ready to print</p>
            </div>
            <div>
              <p className={`text-[length:calc(22px*var(--ts))] font-bold ${flaggedCount > 0 ? 'text-warn' : 'text-text-tertiary'}`}>{flaggedCount}</p>
              <p className="text-[length:calc(12px*var(--ts))] text-ink-2">Needs changes</p>
            </div>
          </div>
        </div>
        <div className="w-full bg-paper-3 rounded-full h-2">
          <div className="h-2 rounded-full bg-good transition-all" style={{ width: `${students.length > 0 ? (adminCount / students.length) * 100 : 0}%` }} />
        </div>
      </div>

      {/* Bulk approve buttons */}
      <div className="flex gap-2 flex-wrap">
        {isAdmin && (
          <button onClick={approveAll} disabled={saving === 'all'}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-[length:calc(12px*var(--ts))] font-medium bg-accent text-white hover:bg-accent-hover disabled:opacity-40">
            <CheckCircle2 size={14} /> Approve all as admin
          </button>
        )}
        <button onClick={downloadComments}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-[length:calc(12px*var(--ts))] font-medium bg-surface-alt text-navy border border-border hover:bg-surface ml-auto">
          <FileDown size={14} /> Download all comments (PDF)
        </button>
      </div>

      {/* Student list */}
      <div className="bg-surface border border-border rounded-xl overflow-hidden">
        <div className="px-4 py-2.5 bg-surface-alt border-b border-border grid grid-cols-[auto,1fr,8rem,6rem] items-center gap-4">
          <span className="w-4" />
          <span className="text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold">Student</span>
          <span className="text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold text-center">Admin approval</span>
          <span className="text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold text-center">Status</span>
        </div>
        {students.map(student => {
          const r = reviews[student.id]
          const adminOk = r?.admin_approved
          const ready = !!adminOk
          const isOpen = expanded === student.id
          const flag = commentFlag(student.id)
          const c = comments[student.id]
          const hasNote = !!r?.reviewer_note
          const noteUnack = hasNote && !r?.reviewer_note_ack

          return (
            <div key={student.id} className={`border-b border-border last:border-0 ${ready ? 'bg-good-soft/30' : ''}`}>
              <div className="px-4 py-3 grid grid-cols-[auto,1fr,8rem,6rem] items-center gap-4 cursor-pointer hover:bg-surface-alt/40"
                onClick={() => setExpanded(isOpen ? null : student.id)}>
                <span className="text-text-tertiary">{isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</span>
                <div className="flex items-center gap-2 flex-wrap min-w-0">
                  <span className="text-[length:calc(13px*var(--ts))] font-medium text-navy">{student.english_name}</span>
                  <span className="text-[length:calc(11.5px*var(--ts))] text-text-tertiary">{student.korean_name}</span>
                  {flag && <span className={`text-[length:calc(11.5px*var(--ts))] px-1.5 py-0.5 rounded border font-medium ${flag.cls}`}>{flag.label}</span>}
                  {noteUnack && <span className="text-[length:calc(11.5px*var(--ts))] px-1.5 py-0.5 rounded border font-medium bg-warn-soft text-warn border-warn/30 inline-flex items-center gap-1"><AlertTriangle size={9} /> Needs changes</span>}
                </div>
                <div className="flex justify-center" onClick={e => e.stopPropagation()}>
                  {isAdmin ? (
                    <button onClick={() => toggleApproval(student.id)}
                      disabled={saving === student.id}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[length:calc(11.5px*var(--ts))] font-medium transition-all ${
                        adminOk ? 'bg-good-soft text-good border border-good/40' : 'bg-surface-alt text-text-tertiary border border-border hover:border-good/40'
                      }`}>
                      {adminOk ? <CheckCircle2 size={13} /> : <Circle size={13} />}
                      {adminOk ? 'Approved' : 'Approve'}
                    </button>
                  ) : (
                    <span className={`text-[length:calc(11.5px*var(--ts))] font-medium ${adminOk ? 'text-good' : 'text-text-tertiary'}`}>
                      {adminOk ? 'Approved' : 'Pending'}
                    </span>
                  )}
                </div>
                <div className="flex justify-center">
                  {ready ? (
                    <Stamp kind="approved" size="sm" date={r?.admin_approved_at} land={justApproved.has(student.id)} />
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[length:calc(11.5px*var(--ts))] text-warn"><Circle size={13} /> Pending</span>
                  )}
                </div>
              </div>

              {isOpen && (
                <div className="px-4 pb-4 pl-11 grid gap-3 bg-surface-alt/20">
                  {/* Teacher comment (read-only) */}
                  <div>
                    <p className="text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold mb-1">Teacher's comment</p>
                    <div className="bg-white border border-border rounded-lg p-3 text-[length:calc(12px*var(--ts))] leading-relaxed text-text-primary whitespace-pre-wrap">
                      {c?.is_skipped ? <span className="italic text-text-tertiary">Comment skipped for this student.</span>
                        : (c?.text?.trim() ? c.text : <span className="italic text-text-tertiary">No comment entered yet.</span>)}
                    </div>
                  </div>
                  {/* Reviewer feedback */}
                  <div>
                    <p className="text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold mb-1">Reviewer feedback{canLeaveFeedback ? ' — flagged to teacher' : ''}</p>
                    {canLeaveFeedback ? (
                      <>
                        <textarea value={noteDraft[student.id] ?? r?.reviewer_note ?? ''}
                          onChange={e => setNoteDraft(prev => ({ ...prev, [student.id]: e.target.value }))}
                          rows={3}
                          placeholder="Leave a note for the teacher (e.g. 'Please expand the Writing comment')…"
                          className="w-full px-3 py-2 border border-border rounded-lg text-[length:calc(12px*var(--ts))] outline-none focus:border-navy resize-none bg-white" />
                        <div className="flex items-center justify-between mt-1.5">
                          <span className="text-[length:calc(11.5px*var(--ts))] text-text-tertiary">
                            {hasNote ? (r?.reviewer_note_ack ? <span className="inline-flex items-center gap-1 text-good"><Check size={11} aria-hidden /> Acknowledged by teacher</span> : 'Flagged — awaiting teacher') : 'Saving a note flags it for the teacher to review.'}
                          </span>
                          <button onClick={() => saveNote(student.id)} disabled={saving === student.id}
                            className="px-3 py-1.5 rounded-lg text-[length:calc(11.5px*var(--ts))] font-medium bg-accent text-white hover:bg-accent-hover disabled:opacity-40">
                            {saving === student.id ? 'Saving…' : 'Save feedback'}
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="bg-white border border-border rounded-lg p-3 text-[length:calc(12px*var(--ts))] text-text-primary whitespace-pre-wrap">
                        {hasNote ? r?.reviewer_note : <span className="italic text-text-tertiary">No reviewer feedback yet.</span>}
                        {hasNote && <div className="text-[length:calc(11.5px*var(--ts))] text-text-tertiary mt-1.5">{r?.reviewer_note_ack ? <span className="inline-flex items-center gap-1 text-good"><Check size={11} aria-hidden /> You marked this reviewed</span> : 'Flagged for your review'}</div>}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ─── Print Center ────────────────────────────────────────────────────
// One place to print report cards: whole grade (all classes, admin), a single
// English class, or a single student. A per-grade "ready to print" flag guards
// against accidental early printing (soft gate — you can still print anyway).
function PrintCenter({ students, semesterId, selectedClass, selectedGrade, isAdmin, allSemesters }: {
  students: any[]; semesterId: string; selectedClass: EnglishClass; selectedGrade: Grade; isAdmin: boolean; allSemesters: any[]
}) {
  const { showToast, currentTeacher } = useApp()
  const [gradeReady, setGradeReady] = useState(false)
  const [loadingReady, setLoadingReady] = useState(true)
  const [savingReady, setSavingReady] = useState(false)
  const [override, setOverride] = useState(false)
  // Progress reports: who, and the options the page builder takes.
  const [prWho, setPrWho] = useState('')
  const [prFull, setPrFull] = useState(false)
  const [prHideCmp, setPrHideCmp] = useState(false)
  // Report cards: who (the whole grade is admin only), and the same comparison option.
  const [rcWho, setRcWho] = useState('')
  const [rcHideCmp, setRcHideCmp] = useState(false)

  useEffect(() => {
    ;(async () => {
      setLoadingReady(true); setOverride(false); setPrWho(''); setRcWho('')
      const { data } = await supabase.from('grade_print_status').select('is_ready')
        .eq('semester_id', semesterId).eq('grade', selectedGrade).maybeSingle()
      setGradeReady(!!data?.is_ready)
      setLoadingReady(false)
    })()
  }, [semesterId, selectedGrade])

  const toggleReady = async () => {
    setSavingReady(true)
    const next = !gradeReady
    const { error } = await supabase.from('grade_print_status').upsert({
      semester_id: semesterId, grade: selectedGrade, is_ready: next,
      updated_by: currentTeacher?.id || null, updated_at: new Date().toISOString(),
    }, { onConflict: 'semester_id,grade' })
    setSavingReady(false)
    if (error) { showToast(error.code === '42P01' ? partNeedsUpdate({ en: 'Marking a grade as printed', ko: '인쇄 표시' }, { en: 'print status', ko: '인쇄 상태' }, false) : `Error: ${error.message}`, { tone: 'error' }); return }
    setGradeReady(next); if (next) setOverride(false)
    logActivity('edited', `Grade ${selectedGrade} ${next ? 'marked ready to print' : 'unmarked as ready to print'}`)
    showToast(next ? `Grade ${selectedGrade} marked ready to print` : `Grade ${selectedGrade} unmarked`)
  }

  const gated = !gradeReady && !override // batch report cards are soft-gated until the grade is marked ready
  const prStudents = prWho ? students.filter((x: any) => x.id === prWho) : students
  const rcStudents = rcWho && rcWho !== 'grade' ? students.filter((x: any) => x.id === rcWho) : students
  const rcBatch = rcWho === '' || rcWho === 'grade'
  const opt = 'flex items-center gap-2 text-[length:calc(12.5px*var(--ts))] text-ink-2 cursor-pointer select-none'
  const sel = 'h-8 px-2 bg-surface border border-rule-2 rounded text-[length:calc(12.5px*var(--ts))] text-ink max-w-full'
  const n = students.length

  return (
    <div className="space-y-6">
      <section className="bg-surface border border-rule-2 rounded-lg p-5">
        <div className="border-b border-rule-2 pb-2 mb-4">
          <h3 className="font-display text-[length:calc(22px*var(--ts))] leading-none text-ink">Progress reports</h3>
          <p className="text-[length:calc(12px*var(--ts))] text-ink-3 mt-1">{selectedClass} · Grade {selectedGrade} · {n} {n === 1 ? 'student' : 'students'}. A report prints as a half page, two to a sheet, when its comment fits; a longer comment gets a full page. The preview says how many sheets.</p>
        </div>
        <div className="grid gap-5 md:grid-cols-[240px_minmax(0,1fr)_auto] items-start">
          <div>
            <p className="eyebrow mb-1.5">Who</p>
            <select value={prWho} onChange={(e: any) => setPrWho(e.target.value)} className={sel}>
              <option value="">Whole class · {n}</option>
              <optgroup label="One student">{students.map((x: any) => <option key={x.id} value={x.id}>{x.english_name} ({x.korean_name})</option>)}</optgroup>
            </select>
          </div>
          <div>
            <p className="eyebrow mb-1.5">Options</p>
            <div className="grid gap-1.5">
              <label className={opt}><input type="checkbox" checked={prFull} onChange={(e: any) => setPrFull(e.target.checked)} /> Full pages for everyone, even where a half page would do</label>
              <label className={opt}><input type="checkbox" checked={prHideCmp} onChange={(e: any) => setPrHideCmp(e.target.checked)} /> Hide the class comparison on every report</label>
            </div>
          </div>
          <div className="md:pt-5">
            <BatchPrintButton key={`pr-${prWho}-${prFull}-${prHideCmp}`} students={prStudents} semesterId={semesterId} className={selectedClass} kind="progress" allSemesters={allSemesters} initialFullForAll={prFull} hideComparisonAll={prHideCmp} />
          </div>
        </div>
      </section>

      <section className="bg-surface border border-rule-2 rounded-lg p-5">
        <div className="flex items-start justify-between gap-4 flex-wrap border-b border-rule-2 pb-2 mb-4">
          <div>
            <h3 className="font-display text-[length:calc(22px*var(--ts))] leading-none text-ink">Report cards</h3>
            <p className="text-[length:calc(12px*var(--ts))] text-ink-3 mt-1">{selectedClass} · Grade {selectedGrade} · {n} {n === 1 ? 'student' : 'students'}. Class and whole-grade prints wait for the grade to be marked ready; one student can be printed any time.</p>
          </div>
          <div className={`inline-flex items-center gap-3 rounded px-3 py-2 border ${gradeReady ? 'border-good/40 bg-good-soft' : 'border-warn/40 bg-warn-soft'}`}>
            {gradeReady ? <CheckCircle2 size={16} className="text-good" /> : <AlertTriangle size={16} className="text-warn" />}
            <span className="text-[length:calc(12.5px*var(--ts))] text-ink">Grade {selectedGrade} {gradeReady ? 'ready to print' : 'not marked ready'}</span>
            <button onClick={toggleReady} disabled={loadingReady || savingReady} className="h-7 px-2.5 rounded border border-rule-2 bg-surface text-[length:calc(12px*var(--ts))] font-medium text-ink-2 hover:text-ink disabled:opacity-50">
              {savingReady ? <Loader2 size={12} className="animate-spin" /> : gradeReady ? 'Unmark' : 'Mark ready'}
            </button>
          </div>
        </div>
        <div className="grid gap-5 md:grid-cols-[240px_minmax(0,1fr)_auto] items-start">
          <div>
            <p className="eyebrow mb-1.5">Who</p>
            <select value={rcWho} onChange={(e: any) => setRcWho(e.target.value)} className={sel}>
              <option value="">Whole class · {n}</option>
              {isAdmin && <option value="grade">Whole Grade {selectedGrade} · every English class</option>}
              <optgroup label="One student">{students.map((x: any) => <option key={x.id} value={x.id}>{x.english_name} ({x.korean_name})</option>)}</optgroup>
            </select>
            {rcWho === 'grade' && <p className="text-[length:calc(11.5px*var(--ts))] text-ink-3 mt-1">Sorted by Korean homeroom (대 → 솔 → 매), then class number.</p>}
          </div>
          <div>
            <p className="eyebrow mb-1.5">Options</p>
            <div className="grid gap-1.5">
              <label className={opt}><input type="checkbox" checked={rcHideCmp} onChange={(e: any) => setRcHideCmp(e.target.checked)} /> Hide the class comparison on every card</label>
            </div>
          </div>
          <div className="md:pt-5">
            {rcBatch && gated ? (
              <div className="flex items-center gap-3 flex-wrap">
                <span className="text-[length:calc(12px*var(--ts))] text-warn">Grade {selectedGrade} isn&apos;t marked ready.</span>
                <button onClick={() => setOverride(true)} className="h-8 px-3 rounded border border-warn/50 bg-warn-soft text-[length:calc(12.5px*var(--ts))] font-medium text-ink hover:border-warn inline-flex items-center gap-1.5"><Printer size={13} /> Print anyway</button>
              </div>
            ) : (
              <BatchPrintButton key={`rc-${rcWho}-${rcHideCmp}`} students={rcStudents} semesterId={semesterId} className={selectedClass} kind="report_card" scope={rcWho === 'grade' ? 'grade' : 'class'} grade={selectedGrade} allSemesters={allSemesters} hideComparisonAll={rcHideCmp} />
            )}
          </div>
        </div>
      </section>
    </div>
  )
}

// ─── Class Summary ──────────────────────────────────────────────────

function ClassSummary({ students, semesterId, semester, lang, selectedClass, selectedGrade }: {
  students: any[]; semesterId: string; semester: any; lang: LangKey; selectedClass: string; selectedGrade: number
}) {
  const [summaries, setSummaries] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (students.length === 0) { setLoading(false); return }
    ;(async () => {
      setLoading(true)
      const studentIds = students.map((s: any) => s.id)
      // Assessment scores (for the calculated component), plus semester_grades (report-card
      // overrides + per-student N/A) and class-level N/A. The summary mirrors the report card:
      // a manual final_grade override always wins over the calculated value, and any domain
      // marked N/A (per-student or whole-class) is excluded from the average.
      const [assessmentsRes, allGradesRes, semGradesRes, classSettingsRes] = await Promise.all([
        supabase.from('assessments').select('*')
          .eq('semester_id', semesterId).eq('grade', selectedGrade).eq('english_class', selectedClass),
        supabase.from('grades').select('*').in('student_id', studentIds),
        supabase.from('semester_grades').select('student_id, domain, final_grade, calculated_grade, is_na, behavior_grade')
          .eq('semester_id', semesterId).in('student_id', studentIds),
        loadClassNa(semesterId, selectedClass, Number(selectedGrade), 'report_card'),
      ])
      const assessments = assessmentsRes.data || []
      const allGrades = allGradesRes.data || []
      const weightTable = await loadAssessmentWeights()
      const semGrades = semGradesRes.data || []
      const classNa: Record<string, boolean> = {}
      DOMAINS.forEach((d) => { classNa[d] = false })
      Object.assign(classNa, classSettingsRes)

      const results = students.map((s: any) => {
        const studentSG = semGrades.filter((sg: any) => sg.student_id === s.id)
        const domainAvgs: Record<string, number | null> = {}
        const domainNa: Record<string, boolean> = {}
        let totalSum = 0, totalCount = 0
        DOMAINS.forEach((domain) => {
          const sg = studentSG.find((g: any) => g.domain === domain)
          const na = classNa[domain] || !!sg?.is_na
          domainNa[domain] = na
          if (na) { domainAvgs[domain] = null; return }
          // Calculated value from raw assessment scores (matches the report card's calc)
          let calc: number | null = null
          const items = itemsForDomain(domain, assessments, (a: any) => allGrades.find((gr: any) => gr.assessment_id === a.id && gr.student_id === s.id))
          if (items.length > 0) {
            const avg = calcWeightedAvg(items, Number(selectedGrade), null, selectedClass, weightTable)
            if (avg != null) calc = Math.round(avg * 10) / 10
          }
          // Report-card override wins; else calculated; else any stored calculated_grade.
          const val = sg?.final_grade ?? calc ?? sg?.calculated_grade ?? null
          domainAvgs[domain] = val
          if (val != null) { totalSum += val; totalCount++ }
        })
        const overall = totalCount > 0 ? Math.round((totalSum / totalCount) * 10) / 10 : null
        const behaviorSG = studentSG.find((g: any) => g.domain === 'overall')
        return { student: s, domainAvgs, domainNa, overall, letter: overall != null ? getLetterGrade(overall) : '\u2014', behaviorGrade: behaviorSG?.behavior_grade || null }
      })
      results.sort((a: any, b: any) => (b.overall || 0) - (a.overall || 0))
      setSummaries(results)
      setLoading(false)
    })()
  }, [students, semesterId, selectedGrade, selectedClass])

  const handlePrint = () => {
    logActivity('printed', `Class summary · ${selectedClass} · Grade ${selectedGrade}`)
    const rows = summaries.map((s: any, i: number) =>
      `<tr><td style="padding:6px 10px;color:#94a3b8">${i + 1}</td>
       <td style="padding:6px 10px;font-weight:500;color:#647FBC">${s.student.english_name} <span style="color:#94a3b8;font-size:10px">${s.student.korean_name}</span></td>
       ${DOMAINS.map((d) => `<td style="padding:6px 10px;text-align:center;font-weight:600;color:${s.domainAvgs[d] != null ? (s.domainAvgs[d] >= 80 ? '#16a34a' : s.domainAvgs[d] >= 60 ? '#647FBC' : '#dc2626') : '#94a3b8'}">${s.domainNa?.[d] ? 'N/A' : (s.domainAvgs[d] != null ? s.domainAvgs[d].toFixed(1) : '\u2014')}</td>`).join('')}
       <td style="padding:6px 10px;text-align:center;font-weight:700;color:#647FBC">${s.overall != null ? s.overall.toFixed(1) : '\u2014'}</td>
       <td style="padding:6px 10px;text-align:center;font-weight:700;color:${s.letter !== '\u2014' ? letterColor(s.letter) : '#999'}">${s.letter}</td></tr>`
    ).join('')
    const pw = window.open('', '_blank'); if (!pw) return
    pw.document.write(`<html><head><title>Class Summary</title><style>
    body{font-family:'Segoe UI',Arial,sans-serif;margin:0;padding:0;background:#f5f0eb}
    .page{max-width:900px;margin:20px auto;overflow:hidden;border-radius:12px;box-shadow:0 2px 12px rgba(0,0,0,0.08)}
    table{border-collapse:collapse;width:100%;font-size:11px}
    th{background:#f0eae3;padding:8px 10px;border-bottom:2px solid #d4c8b8;font-size:9px;text-transform:uppercase;letter-spacing:1px;color:#647FBC}
    td{padding:6px 10px;border-bottom:1px solid #C8CED8}
    tr:nth-child(even) td{background:#faf8f5}
    @media print{@page{size:A4 landscape;margin:8mm}body{background:white}.page{margin:0;box-shadow:none;border-radius:0}}
    </style></head><body><div class="page">
    <div style="background:#647FBC;padding:16px 24px;color:white;display:flex;justify-content:space-between;align-items:center">
      <div>
        <p style="font-size:10px;text-transform:uppercase;letter-spacing:2px;opacity:0.6">Class Summary</p>
        <p style="font-size:20px;font-weight:700;font-family:Georgia,serif;margin-top:4px">${selectedClass} -- Grade ${selectedGrade}</p>
      </div>
      <div style="text-align:right">
        <p style="font-size:12px;opacity:0.7">${summaries.length} students</p>
        <p style="font-size:11px;opacity:0.5">${new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</p>
      </div>
    </div>
    <div style="background:white;padding:16px">
    <table><thead><tr><th style="text-align:left">#</th><th style="text-align:left">Student</th>${DOMAINS.map((d) => `<th style="text-align:center">${DOMAIN_PRINT[d]}</th>`).join('')}<th style="text-align:center">Overall</th><th style="text-align:center">Grade</th></tr></thead><tbody>${rows}</tbody></table>
    </div>
    <div style="background:#EDF1F8;padding:10px 24px;text-align:center;border-top:1px solid #C8CED8;font-size:9px;color:#b8b0a6;letter-spacing:1px">Daewoo Elementary School \u00b7 English Program</div>
    </div></body></html>`)
    pw.document.close(); pw.print()
  }

  if (loading) return <Loading rows={5} />

  const classAvgs: Record<string, number> = {}
  DOMAINS.forEach((d) => {
    const vals = summaries.filter((s: any) => s.domainAvgs[d] != null).map((s: any) => s.domainAvgs[d])
    classAvgs[d] = vals.length > 0 ? Math.round(vals.reduce((a: number, b: number) => a + b, 0) / vals.length * 10) / 10 : 0
  })

  return (
    <div className="space-y-4">
      <div className="bg-accent-light border border-border rounded-xl p-5 flex items-center justify-between">
        <div className="flex gap-6">
          {DOMAINS.map((d) => (
            <div key={d} className="text-center">
              <p className="text-[length:calc(12px*var(--ts))] text-ink-2 font-semibold">{DOMAIN_SHORT[d]}</p>
              <p className="text-lg font-bold text-navy">{classAvgs[d] > 0 ? `${classAvgs[d]}%` : '\u2014'}</p>
            </div>
          ))}
        </div>
        <button onClick={handlePrint} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[length:calc(11.5px*var(--ts))] font-medium border border-border hover:bg-surface-alt"><Printer size={13} /> Print</button>
      </div>

      <div className="bg-surface border border-border rounded-xl shadow-sm overflow-hidden">
        <table className="w-full text-[length:calc(13px*var(--ts))]">
          <thead><tr className="bg-surface-alt">
            <th className="text-left px-4 py-2.5 text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold w-8">#</th>
            <th className="text-left px-4 py-2.5 text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold">Student</th>
            {DOMAINS.map((d) => <th key={d} className="text-center px-3 py-2.5 text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold">{DOMAIN_SHORT[d]}</th>)}
            <th className="text-center px-4 py-2.5 text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold">Overall</th>
            <th className="text-center px-4 py-2.5 text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold">Grade</th>
          </tr></thead>
          <tbody>
            {summaries.map((s: any, i: number) => (
              <tr key={s.student.id} className="border-t border-border table-row-hover">
                <td className="px-4 py-2.5 text-text-tertiary">{i + 1}</td>
                <td className="px-4 py-2.5"><span className="font-medium">{s.student.english_name}</span><span className="text-text-tertiary ml-2 text-[length:calc(11.5px*var(--ts))]">{s.student.korean_name}</span></td>
                {DOMAINS.map((d) => (
                  <td key={d} className="px-3 py-2.5 text-center">
                    {s.domainNa?.[d] ? <span className="text-[length:calc(11.5px*var(--ts))] font-semibold text-text-tertiary">N/A</span> : s.domainAvgs[d] != null ? <span className={`font-semibold ${s.domainAvgs[d] >= 90 ? 'text-good' : s.domainAvgs[d] >= 80 ? 'text-info' : s.domainAvgs[d] >= 70 ? 'text-warn' : 'text-bad'}`}>{s.domainAvgs[d].toFixed(1)}</span> : <span className="text-text-tertiary">&mdash;</span>}
                  </td>
                ))}
                <td className="px-4 py-2.5 text-center font-bold text-navy">{s.overall != null ? s.overall.toFixed(1) : '\u2014'}</td>
                <td className="px-4 py-2.5 text-center font-bold text-[length:calc(15px*var(--ts))]" style={{ color: s.letter !== '\u2014' ? letterColor(s.letter) : '#999' }}>{s.letter}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ─── Class Overview (shared by Progress Report + Report Card) ────────
// Domain averages, completion stats, class-level N/A toggles, and a per-student
// status table. The class N/A flags live in `class_report_settings`, one set per
// document (src/lib/classNa.ts), so the progress report and the report card differ.
function ClassOverview({ students, semesterId, semester, selectedClass, selectedGrade, onSelectStudent, reportType = 'progress_report', allSemesters = [], isAdmin = false, canEdit = true }: {
  students: any[]; semesterId: string; semester: any;
  selectedClass: EnglishClass; selectedGrade: Grade;
  onSelectStudent: (studentId: string) => void;
  reportType?: 'progress_report' | 'report_card';
  allSemesters?: any[]; isAdmin?: boolean; canEdit?: boolean;
}) {
  const isCard = reportType === 'report_card'
  const { showToast, currentTeacher } = useApp()
  const [loading, setLoading] = useState(true)
  const [classNa, setClassNa] = useState<Record<string, boolean>>({})
  const [studentRows, setStudentRows] = useState<Array<{ student: any; status: Record<string, 'graded' | 'na' | 'empty'>; isComplete: boolean; hasComment: boolean; commentSkipped: boolean }>>([])
  const [domainAvgs, setDomainAvgs] = useState<Record<string, number | null>>({})
  const [savingNa, setSavingNa] = useState<string | null>(null)
  const [progressNa, setProgressNa] = useState<Record<string, boolean>>({})
  const [assessCounts, setAssessCounts] = useState<Record<string, number>>({})

  const load = useCallback(async () => {
    setLoading(true)
    if (students.length === 0) {
      setClassNa({}); setStudentRows([]); setDomainAvgs({}); setLoading(false); return
    }
    const studentIds = students.map(s => s.id)

    // Grades come straight from the assessments: sync the whole class first so
    // nobody has to open each report one by one for a grade to appear.
    await syncSemesterGrades({ semesterId, semesterType: semester?.type, englishClass: selectedClass, grade: Number(selectedGrade), students })

    // Class N/A flags for this document; for the report card also October's, to offer a carry-over,
    // and this semester's assessment counts per area, so a chip can say why a letter is missing.
    const [cna, otherNa, assessRes] = await Promise.all([
      loadClassNa(semesterId, selectedClass, Number(selectedGrade), reportType),
      reportType === 'report_card' ? loadClassNa(semesterId, selectedClass, Number(selectedGrade), 'progress_report') : Promise.resolve({} as Record<string, boolean>),
      supabase.from('assessments').select('domain, mixed, domain_split').eq('semester_id', semesterId).eq('grade', selectedGrade).eq('english_class', selectedClass),
    ])
    setProgressNa(otherNa); setAssessCounts(assessmentCounts(assessRes.data || []))

    // Bulk load all student grades + comments for this class+semester
    const [allGradesRes, allComments] = await Promise.all([
      supabase.from('semester_grades').select('student_id, domain, final_grade, calculated_grade, is_na')
        .eq('semester_id', semesterId).in('student_id', studentIds),
      loadClassComments(semesterId, reportType, studentIds),
    ])
    const allGrades = allGradesRes.data || []
    const commentsByStudent: Record<string, { text: string; skipped: boolean }> = {}
    allComments.rows.forEach((c: any) => { commentsByStudent[c.student_id] = { text: (c.text || '').trim(), skipped: !!c.is_skipped } })

    const rows = students.map(student => {
      const myGrades = allGrades.filter((g: any) => g.student_id === student.id)
      const status: Record<string, 'graded' | 'na' | 'empty'> = {}
      let scoredCount = 0
      let naCount = 0
      DOMAINS.forEach(d => {
        const sg = myGrades.find((g: any) => g.domain === d)
        const studentNa = !!sg?.is_na
        const grade = sg ? (sg.final_grade ?? sg.calculated_grade ?? null) : null
        if (studentNa || cna[d]) { status[d] = 'na'; naCount++ }
        else if (grade != null) { status[d] = 'graded'; scoredCount++ }
        else { status[d] = 'empty' }
      })
      const isComplete = (scoredCount + naCount) === DOMAINS.length
      const c = commentsByStudent[student.id]
      const hasComment = !!(c && (c.text || c.skipped))
      const commentSkipped = !!c?.skipped
      return { student, status, isComplete, hasComment, commentSkipped }
    })

    // Class domain averages — exclude student-level is_na; class-N/A → null
    const avgs: Record<string, number | null> = {}
    DOMAINS.forEach(d => {
      if (cna[d]) { avgs[d] = null; return }
      const vals = allGrades.filter((g: any) => g.domain === d && !g.is_na)
        .map((g: any) => g.final_grade ?? g.calculated_grade)
        .filter((v: any) => v != null) as number[]
      avgs[d] = vals.length > 0 ? Math.round(vals.reduce((a: number, b: number) => a + b, 0) / vals.length * 10) / 10 : null
    })

    setClassNa(cna)
    setStudentRows(rows)
    setDomainAvgs(avgs)
    setLoading(false)
  }, [students, semesterId, semester?.type, selectedClass, selectedGrade, reportType])

  useEffect(() => { load() }, [load])

  const toggleClassNa = async (domain: string) => {
    setSavingNa(domain)
    const newVal = !classNa[domain]
    const error = await saveClassNa(semesterId, selectedClass, Number(selectedGrade), reportType, domain, newVal, currentTeacher?.id || null)
    setSavingNa(null)
    if (error) { showToast(error); return }
    const docName = reportType === 'report_card' ? 'report card' : 'progress report'
    showToast(newVal ? `${DOMAIN_SHORT[domain]} marked N/A on the ${docName}` : `${DOMAIN_SHORT[domain]} N/A removed from the ${docName}`)
    logActivity('settings', `${docName} domain ${domain} ${newVal ? 'marked N/A' : 'N/A removed'} · ${selectedClass} · Grade ${selectedGrade}`)
    load()
  }
  // October's N/A flags that the report card does not have yet, copied across in one click.
  const carryOver = async () => {
    const todo = carryOverCandidates(progressNa, classNa)
    if (!todo.length) return
    setSavingNa('carry')
    for (const d of todo) {
      const error = await saveClassNa(semesterId, selectedClass, Number(selectedGrade), 'report_card', d, true, currentTeacher?.id || null)
      if (error) { showToast(error); break }
    }
    setSavingNa(null)
    logActivity('settings', `Report card N/A carried over from the progress report: ${todo.join(', ')} · ${selectedClass} · Grade ${selectedGrade}`)
    load()
  }

  if (loading) return <Loading rows={5} />

  if (students.length === 0) {
    return <div className="bg-surface border border-border rounded-xl p-12 text-center text-text-tertiary">No students in this class.</div>
  }

  const completeCount = studentRows.filter(r => r.isComplete).length
  const commentCount = studentRows.filter(r => r.hasComment).length
  return (
    <div className="space-y-8">
      <div className="flex items-baseline justify-between gap-3 border-b border-rule-2 pb-2">
        <h2 className="font-display text-[length:calc(26px*var(--ts))] leading-none text-ink">{semester.name} <span className="text-ink-3">· {isCard ? 'Report cards' : 'Progress reports'}</span></h2>
        <span className="eyebrow">{completeCount} / {students.length} graded · {commentCount} / {students.length} commented</span>
      </div>

      <div>
        <p className="eyebrow mb-2">Class domain averages</p>
        <div className="grid grid-cols-5 border-t border-b border-rule-2">
          {DOMAINS.map(dom => {
            const v = classNa[dom] ? null : domainAvgs[dom]
            return (
              <div key={dom} className="px-3 py-3 border-r border-rule last:border-r-0">
                <p className="eyebrow truncate">{DOMAIN_SHORT[dom]}</p>
                <p className={`font-display text-[length:calc(26px*var(--ts))] leading-none mt-1.5 tabular-nums ${classNa[dom] ? 'text-ink-3' : v != null && v < 70 ? 'text-bad' : 'text-ink'}`}>{classNa[dom] ? 'N/A' : v != null ? `${v.toFixed(1)}%` : '—'}</p>
              </div>
            )
          })}
        </div>
      </div>

      <div>
        <div className="flex items-baseline gap-3 mb-1">
          <p className="eyebrow">Not assessed on the {reportType === 'report_card' ? 'report card' : 'progress report'}</p>
          <p className="text-[length:calc(11.5px*var(--ts))] text-ink-3">Mark an area N/A for the whole class; every {reportType === 'report_card' ? 'report card' : 'progress report'} shows N/A for it. The progress report and the report card each have their own.{!canEdit ? ` Read-only: only ${selectedClass}'s teacher or an admin can change these.` : ''}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {DOMAINS.map(dom => {
            const isOn = !!classNa[dom]
            const saving = savingNa === dom
            return (
              <button key={dom} onClick={() => toggleClassNa(dom)} disabled={saving || !canEdit}
                className={`px-2.5 h-7 rounded-full border text-[length:calc(12px*var(--ts))] font-medium ${isOn ? 'bg-ink text-paper border-ink' : 'bg-surface text-ink-2 border-rule-2 hover:border-ink-3'} disabled:opacity-60`}>
                {DOMAIN_SHORT[dom]}{isOn ? ' · N/A' : ''}
              </button>
            )
          })}
        </div>
        {(() => {
          const none = DOMAINS.filter(dom => (assessCounts[dom] ?? 0) === 0 && !classNa[dom])
          const naWithWork = DOMAINS.filter(dom => classNa[dom] && (assessCounts[dom] ?? 0) > 0)
          const carry = reportType === 'report_card' ? carryOverCandidates(progressNa, classNa) : []
          if (!none.length && !naWithWork.length && !carry.length) return null
          return (
            <div className="mt-1.5 grid gap-0.5 text-[length:calc(11.5px*var(--ts))] text-ink-3">
              {none.length > 0 && <p>No assessments yet this semester: {none.map(d => DOMAIN_SHORT[d]).join(', ')}.</p>}
              {naWithWork.length > 0 && <p>N/A but assessed: {naWithWork.map(d => `${DOMAIN_SHORT[d]} (${assessCounts[d]})`).join(', ')}.</p>}
              {carry.length > 0 && canEdit && (
                <p>N/A on the progress report: {carry.map(d => DOMAIN_SHORT[d]).join(', ')}. <button onClick={carryOver} disabled={savingNa === 'carry'} className="underline underline-offset-2 text-accent hover:text-accent-hover disabled:opacity-60">Carry over to the report card</button></p>
              )}
            </div>
          )
        })()}
      </div>

      <div>
        <div className="flex items-baseline justify-between mb-1">
          <p className="eyebrow">Students</p>
          <p className="text-[length:calc(11.5px*var(--ts))] text-ink-3">Click a student to open their {isCard ? 'report card' : 'progress report'}</p>
        </div>
        <div className="table-scroll pin-first">
        <table className="w-full text-[length:calc(13px*var(--ts))] border-t border-rule-2">
          <thead>
            <tr>
              <th className="text-left py-2 px-2 eyebrow font-semibold border-b border-rule">Student</th>
              {DOMAINS.map(d => <th key={d} className="text-center py-2 px-1 eyebrow font-semibold border-b border-rule">{DOMAIN_SHORT[d]}</th>)}
              <th className="text-center py-2 px-2 eyebrow font-semibold border-b border-rule">Comment</th>
              <th className="py-2 px-2 border-b border-rule"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-rule">
            {studentRows.map(({ student, status, isComplete, hasComment, commentSkipped }) => (
              <tr key={student.id} onClick={() => onSelectStudent(student.id)} className="cursor-pointer hover:bg-paper-2/60">
                <td className="py-2 px-2"><span className="font-medium text-ink">{student.english_name}</span><span className="text-ink-3 ml-2 text-[length:calc(12px*var(--ts))]">{student.korean_name} · #{student.class_number}</span></td>
                {DOMAINS.map(d => (
                  <td key={d} className="text-center py-2 px-1">
                    {status[d] === 'graded' && <span title="Graded" className="inline-block w-2.5 h-2.5 rounded-full bg-good" />}
                    {status[d] === 'na' && <span title="N/A" className="text-[length:calc(11.5px*var(--ts))] font-semibold text-ink-3">N/A</span>}
                    {status[d] === 'empty' && <span title="No grade" className="inline-block w-2.5 h-2.5 rounded-full border border-rule-2" />}
                  </td>
                ))}
                <td className="text-center py-2 px-2">
                  {commentSkipped ? <span title="Comment skipped" className="text-ink-3 text-[length:calc(11.5px*var(--ts))] font-semibold">Skip</span> : hasComment ? <span title="Comment written" className="text-good font-bold">&#10003;</span> : <span title="No comment" className="text-ink-3">&mdash;</span>}
                </td>
                <td className="text-right py-2 px-2 text-ink-3"><ChevronRight size={14} className={isComplete ? '' : 'opacity-50'} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
        <div className="flex items-center justify-between flex-wrap gap-3 border-t border-rule-2 pt-4">
          <div className="text-[length:calc(11.5px*var(--ts))] text-ink-3">Save as PDF in the print dialog to download the whole class as one file.</div>
          <div className="flex items-center gap-3 flex-wrap">
            <BatchPrintButton students={students} semesterId={semesterId} className={selectedClass} kind={isCard ? 'report_card' : 'progress'} allSemesters={allSemesters} />
            {isCard && isAdmin && <BatchPrintButton students={students} semesterId={semesterId} className={selectedClass} kind="report_card" scope="grade" grade={selectedGrade} allSemesters={allSemesters} />}
          </div>
        </div>
    </div>
  )
}
