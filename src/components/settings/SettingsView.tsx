'use client'

import Loading from '@/components/brand/Loading'
import { logActivity } from '@/lib/activity'
import { useScheduleRules, saveScheduleRules, WEEKDAY_LABELS } from '@/lib/scheduleRules'

import { useState, useEffect } from 'react'
import { useApp } from '@/lib/context'
import { useUnsaved } from '@/lib/unsaved'
import { supabase } from '@/lib/supabase'
import { invalidateAssessmentWeights } from '@/lib/assessmentWeights'
import { DEFAULT_LADDER, loadLadderSettings, saveLadderSettings, type LadderSettings } from '@/lib/behaviorLadder'
import OfficeJobsSection from './OfficeJobsSection'
import OvertimeSection from './OvertimeSection'
import { serif as classicSerif, sans as classicSans, clean as cleanFont, readable as readableFont } from '@/app/fonts'
import { FONTS, TEXT_SIZES, type FontChoice, type TextSize, currentFont, currentTextSize, setFont, setTextSize, onDisplayChange } from '@/lib/display'
import { Teacher, ENGLISH_CLASSES, EnglishClass } from '@/types'
import { classToColor, classToTextColor, canManageSemesters, DEFAULT_WEIGHTS, AssessmentType } from '@/lib/utils'
import { Save, Loader2, UserCog, School, CalendarDays, Plus, Trash2, Target, AlertTriangle, Scale, ChevronDown, Archive, ArchiveRestore, X, Type, Check } from 'lucide-react'
import Overlay from '@/components/ui/Overlay'

export default function SettingsView() {
  const { language, showToast, currentTeacher } = useApp()
  const isAdmin = currentTeacher?.role === 'admin' || currentTeacher?.is_head_teacher
  const isRoleAdmin = currentTeacher?.role === 'admin'

  const sections: [string, string][] = [
    ['display', language === 'ko' ? '화면 글꼴' : 'Display'],
    ['teachers', language === 'ko' ? '교사' : 'Teachers'], ['semesters', language === 'ko' ? '학기' : 'Semesters'], ['schedule', language === 'ko' ? '수업 없는 요일' : 'Days with no class'], ['office', language === 'ko' ? '사무실 청소' : 'Office jobs'],
    ['benchmarks', language === 'ko' ? '프로그램 기준' : 'Program benchmarks'], ['weights', language === 'ko' ? '평가 가중치' : 'Assessment weights'],
    ['ladder', language === 'ko' ? '행동 단계' : 'Behavior ladder'],
    ...(isRoleAdmin ? [['overtime', language === 'ko' ? '초과근무' : 'Overtime'] as [string, string]] : []),
    ...(isAdmin ? [['classes', language === 'ko' ? '반 관리' : 'Classes'] as [string, string]] : []), ['school', language === 'ko' ? '학교 정보' : 'School information'],
  ]
  return (
    <div className="px-8 py-6 animate-fade-in">
      <div className="mb-6">
        <h1 className="font-display text-[length:calc(34px*var(--ts))] leading-none text-ink">{language === 'ko' ? '설정' : 'Settings'}</h1>
        <p className="text-[length:calc(13.5px*var(--ts))] text-ink-2 mt-2">{language === 'ko' ? '교사, 학기, 기준, 가중치' : 'Teachers · semesters · benchmarks · weights'}</p>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-[220px_minmax(0,1fr)] gap-10">
        <nav className="lg:sticky lg:top-[140px] self-start grid gap-0.5 text-[length:calc(12.5px*var(--ts))] border-t border-rule-2 pt-3" aria-label="Settings sections">
          {sections.map(([id, l]) => <a key={id} href={`#set-${id}`} onClick={e => { e.preventDefault(); document.getElementById(`set-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }} className="px-2 py-1 rounded text-ink-2 hover:text-ink hover:bg-paper-2">{l}</a>)}
        </nav>
        <div className="min-w-0 max-w-4xl">
          <DisplaySection />
          <TeacherSection />
          <SemesterSection />
          <ScheduleRulesSection />
          <OfficeJobsSection />
          <ProgramBenchmarksSection />
          <AssessmentWeightsSection />
          <BehaviorLadderSection />
          {isRoleAdmin && <OvertimeSection />}
          {isAdmin && <ClassManagementSection />}
          <SchoolInfoSection />
        </div>
      </div>
    </div>
  )
}

// ─── Display: typeface and text size ─────────────────────────────
// Saved in this browser only, so each teacher picks what is easiest for them
// to read without changing it for anyone else. Samples name each face
// directly (not through --font-sans) so each card shows its own font
// whichever one is chosen.
const KR = "var(--font-kr, 'Apple SD Gothic Neo'), 'Malgun Gothic', sans-serif"
const FONT_INFO: Record<FontChoice, { en: string; ko: string; noteEn: string; noteKo: string; family: string }> = {
  classic: { en: 'Classic', ko: '기본', noteEn: 'Serif headings with a sans body. The original look.', noteKo: '제목은 명조, 본문은 고딕. 원래 모양입니다.', family: `${classicSans.style.fontFamily}, ${KR}` },
  clean: { en: 'Clean', ko: '깔끔하게', noteEn: 'Inter everywhere. Plain, even, familiar.', noteKo: '모든 글자를 Inter로. 단정하고 익숙합니다.', family: `${cleanFont.style.fontFamily}, ${KR}` },
  readable: { en: 'Easy to read', ko: '읽기 쉽게', noteEn: 'Atkinson Hyperlegible, made so letters like I, l and 1 never look alike.', noteKo: 'Atkinson Hyperlegible. I, l, 1처럼 비슷한 글자를 쉽게 구별합니다.', family: `${readableFont.style.fontFamily}, ${KR}` },
  system: { en: 'This device', ko: '기기 기본', noteEn: 'The font your computer already uses for everything else.', noteKo: '컴퓨터에서 평소 쓰는 글꼴입니다.', family: `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, ${KR}` },
}

function DisplaySection() {
  const { language, spelling, setSpelling } = useApp()
  const ko = language === 'ko'
  const [font, setFontState] = useState<FontChoice>('classic')
  const [size, setSizeState] = useState<TextSize>('standard')
  useEffect(() => {
    const sync = () => { setFontState(currentFont()); setSizeState(currentTextSize()) }
    sync()
    return onDisplayChange(sync)
  }, [])
  const sizeLabel: Record<TextSize, string> = ko ? { standard: '보통', larger: '크게', largest: '아주 크게' } : { standard: 'Standard', larger: 'Larger', largest: 'Largest' }

  return (
    <div id="set-display" className="mb-10 scroll-mt-[140px]">
      <div className="flex items-center gap-2 mb-4">
        <Type size={18} className="text-ink-3" />
        <h3 className="font-display text-[length:calc(22px*var(--ts))] leading-none text-ink">{ko ? '화면 글꼴' : 'Display'}</h3>
      </div>
      <div className="border-t border-rule-2 pt-5">
        <p className="text-[length:calc(13px*var(--ts))] text-ink-2 mb-4">
          {ko ? '이 브라우저에만 저장됩니다. 다른 선생님의 화면은 바뀌지 않습니다.' : 'Saved in this browser only. Nobody else’s screen changes.'}
        </p>
        <p className="eyebrow mb-2">{ko ? '글꼴' : 'Font'}</p>
        <div role="radiogroup" aria-label={ko ? '글꼴' : 'Font'} className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
          {FONTS.map(f => {
            const info = FONT_INFO[f]
            const on = font === f
            return (
              <button key={f} role="radio" aria-checked={on} onClick={() => setFont(f)}
                className={`text-left p-4 rounded border transition-colors ${on ? 'border-accent bg-accent-light/40' : 'border-rule-2 bg-surface hover:border-ink-3'}`}>
                <div className="flex items-center gap-2 mb-1">
                  <span className="font-semibold text-ink text-[length:calc(13px*var(--ts))]">{ko ? info.ko : info.en}</span>
                  {on && <Check size={14} className="text-accent ml-auto" />}
                </div>
                <div style={{ fontFamily: info.family }} className="text-ink text-[length:calc(17px*var(--ts))] leading-snug mb-1.5">
                  {f === 'classic' && <span style={{ fontFamily: `${classicSerif.style.fontFamily}, Georgia, ${KR}` }} className="block text-[length:calc(19px*var(--ts))]">Minji read 112 words</span>}
                  {f !== 'classic' && <span className="block text-[length:calc(19px*var(--ts))]">Minji read 112 words</span>}
                  <span className="block text-[length:calc(13.5px*var(--ts))] text-ink-2">Il1 O0 rn m · 민지 · 3.8 · Proficient</span>
                </div>
                <p className="text-[length:calc(12px*var(--ts))] text-ink-3">{ko ? info.noteKo : info.noteEn}</p>
              </button>
            )
          })}
        </div>
        <p className="eyebrow mb-2">{ko ? '글자 크기' : 'Text size'}</p>
        <div role="radiogroup" aria-label={ko ? '글자 크기' : 'Text size'} className="inline-flex border border-rule-2 rounded overflow-hidden">
          {TEXT_SIZES.map((t, i) => (
            <button key={t} role="radio" aria-checked={size === t} onClick={() => setTextSize(t)}
              className={`px-4 py-2 text-[length:calc(13px*var(--ts))] ${i > 0 ? 'border-l border-rule-2' : ''} ${size === t ? 'bg-ink text-paper font-semibold' : 'bg-surface text-ink-2 hover:bg-paper-2'}`}>
              {sizeLabel[t]}
            </button>
          ))}
        </div>
        <p className="eyebrow mb-2 mt-6">{ko ? '영어 철자' : 'Spelling'}</p>
        <div role="radiogroup" aria-label={ko ? '영어 철자' : 'Spelling'} className="inline-flex border border-rule-2 rounded overflow-hidden">
          {(['us', 'uk'] as const).map((v, i) => (
            <button key={v} role="radio" aria-checked={spelling === v} onClick={() => setSpelling(v)}
              className={`px-4 py-2 text-[length:calc(13px*var(--ts))] ${i > 0 ? 'border-l border-rule-2' : ''} ${spelling === v ? 'bg-ink text-paper font-semibold' : 'bg-surface text-ink-2 hover:bg-paper-2'}`}>
              {v === 'us' ? (ko ? '미국식 (color, practice)' : 'American (color, practice)') : (ko ? '영국식 (colour, practise)' : 'British (colour, practise)')}
            </button>
          ))}
        </div>
        <p className="text-[length:calc(12px*var(--ts))] text-ink-3 mt-2 max-w-[62ch]">
          {ko ? '앱이 넣는 문구(성적표 코멘트, 수업 계획의 학습 목표 칩, 단원 설명)의 철자입니다. 선생님이 직접 쓴 글은 바뀌지 않습니다.' : 'For the words the app supplies: report comment phrases, the objective chips in lesson plans and unit text. What you type yourself is never changed.'}
        </p>
      </div>
    </div>
  )
}

function TeacherSection() {
  const { language, showToast, currentTeacher } = useApp()
  const [teachers, setTeachers] = useState<Teacher[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState<string | null>(null)
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [deleteConfirm, setDeleteConfirm] = useState<Teacher | null>(null)
  const [deleteStats, setDeleteStats] = useState<{ students: number; logs: number; grades: number } | null>(null)

  useEffect(() => {
    async function load() {
      const { data } = await supabase
        .from('teachers')
        .select('*')
        .eq('is_active', true)
        .order('english_class')
      if (data) setTeachers(data)
      setLoading(false)
    }
    load()
  }, [])

  const handleSave = async (teacher: Teacher) => {
    const newName = edits[teacher.id]
    if (!newName || newName === teacher.name) return

    setSaving(teacher.id)
    const { error } = await supabase
      .from('teachers')
      .update({ name: newName })
      .eq('id', teacher.id)

    if (error) {
      showToast(`Error: ${error.message}`)
    } else {
      setTeachers((prev: any[]) => prev.map((t: any) => t.id === teacher.id ? { ...t, name: newName } : t))
      showToast(language === 'ko' ? `${newName}(으)로 변경됨` : `Updated to ${newName}`)
      logActivity('settings', `Teacher renamed to ${newName}`)
    }
    setSaving(null)
  }

  const startDelete = async (teacher: Teacher) => {
    // Fetch stats about this teacher's data
    const [{ count: studentCount }, { count: logCount }, { count: gradeCount }] = await Promise.all([
      supabase.from('students').select('*', { count: 'exact', head: true }).eq('teacher_id', teacher.id).eq('is_active', true),
      supabase.from('behavior_logs').select('*', { count: 'exact', head: true }).eq('teacher_id', teacher.id),
      supabase.from('grades').select('*', { count: 'exact', head: true }).eq('entered_by', teacher.id),
    ])
    setDeleteStats({ students: studentCount || 0, logs: logCount || 0, grades: gradeCount || 0 })
    setDeleteConfirm(teacher)
  }

  const handleDelete = async () => {
    if (!deleteConfirm) return
    setSaving(deleteConfirm.id)
    // Soft delete: set is_active = false, unassign students
    await supabase.from('students').update({ teacher_id: null }).eq('teacher_id', deleteConfirm.id)
    const { error } = await supabase.from('teachers').update({ is_active: false }).eq('id', deleteConfirm.id)
    if (error) {
      showToast(`Error: ${error.message}`)
    } else {
      setTeachers(prev => prev.filter(t => t.id !== deleteConfirm.id))
      logActivity('settings', `Teacher deactivated: ${deleteConfirm.name}`)
      showToast(language === 'ko' ? '교사가 비활성화됨' : `${deleteConfirm.name} deactivated`)
    }
    setSaving(null)
    setDeleteConfirm(null)
    setDeleteStats(null)
  }

  const handleExportTeacherData = async (teacher: Teacher) => {
    // Export all data associated with this teacher as JSON
    const [{ data: students }, { data: logs }, { data: grades }] = await Promise.all([
      supabase.from('students').select('*').eq('teacher_id', teacher.id),
      supabase.from('behavior_logs').select('*').eq('teacher_id', teacher.id),
      supabase.from('grades').select('*').eq('entered_by', teacher.id),
    ])
    const exportData = { teacher, students, behavior_logs: logs, grades, exported_at: new Date().toISOString() }
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = `teacher-data-${teacher.name.replace(/\s+/g, '-')}.json`
    a.click(); URL.revokeObjectURL(url)
    showToast(language === 'ko' ? '데이터 다운로드됨' : 'Data exported')
  }

  // Core class teachers cannot be deleted
  const coreClasses = ['Lily', 'Camellia', 'Daisy', 'Sunflower', 'Marigold', 'Snapdragon']
  const isCore = (t: Teacher) => coreClasses.includes(t.english_class) || t.role === 'admin'

  return (
    <div id="set-teachers" className="mb-10 scroll-mt-[140px]">
      <div className="flex items-center gap-2 mb-4">
        <UserCog size={18} className="text-ink-3" />
        <h3 className="font-display text-[length:calc(22px*var(--ts))] leading-none text-ink">
          {language === 'ko' ? '교사 관리' : 'Teacher management'}
        </h3>
      </div>
      <p className="text-[length:calc(12.5px*var(--ts))] text-ink-3 mb-4">
        {language === 'ko' ? '교사 이름을 수정하고 Enter를 누르거나 저장 버튼을 클릭하세요.' : 'Edit teacher names and press Enter or click Save. Non-core teachers can be deactivated.'}
      </p>

      <div className="border border-rule-2 rounded-md overflow-hidden">
        {loading ? (
          <Loading kind="quiet" rows={4} />
        ) : (
          <table className="w-full text-[length:calc(13px*var(--ts))]">
            <thead>
              <tr className="bg-paper-2">
                <th className="text-left px-5 py-3 text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold">
                  {language === 'ko' ? '영어반' : 'English class'}
                </th>
                <th className="text-left px-5 py-3 text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold">
                  {language === 'ko' ? '교사 이름' : 'Teacher name'}
                </th>
                <th className="text-left px-5 py-3 text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold">
                  {language === 'ko' ? '역할' : 'Role'}
                </th>
                <th className="px-5 py-3 w-32"></th>
              </tr>
            </thead>
            <tbody>
              {teachers.map((teacher: any) => {
                const edited = edits[teacher.id] !== undefined && edits[teacher.id] !== teacher.name
                return (
                  <tr key={teacher.id} className="border-t border-border">
                    <td className="px-5 py-3">
                      {teacher.english_class === 'Admin' ? (
                        <span className="text-[length:calc(12px*var(--ts))] font-semibold text-navy">Admin</span>
                      ) : (
                        <span className="inline-flex px-2.5 py-0.5 rounded-full text-[length:calc(11.5px*var(--ts))] font-bold"
                          style={{
                            backgroundColor: classToColor(teacher.english_class as EnglishClass),
                            color: classToTextColor(teacher.english_class as EnglishClass),
                          }}>
                          {teacher.english_class}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3">
                      <input
                        value={edits[teacher.id] ?? teacher.name}
                        onChange={(e: any) => setEdits((prev: any) => ({ ...prev, [teacher.id]: e.target.value }))}
                        onKeyDown={(e: any) => { if (e.key === 'Enter') handleSave(teacher) }}
                        className={`px-3 py-1.5 border rounded-lg text-[length:calc(13px*var(--ts))] outline-none w-48 transition-colors ${
                          edited ? 'border-gold bg-warm-light' : 'border-border'
                        } focus:border-navy`}
                      />
                    </td>
                    <td className="px-5 py-3 text-text-secondary capitalize">{teacher.role}</td>
                    <td className="px-5 py-3 flex items-center gap-1">
                      {edited && (
                        <button onClick={() => handleSave(teacher)} disabled={saving === teacher.id}
                          className="inline-flex items-center gap-1 px-3 py-1 rounded-lg text-[length:calc(11.5px*var(--ts))] font-medium bg-accent text-white hover:bg-accent-hover">
                          {saving === teacher.id ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
                          {language === 'ko' ? '저장' : 'Save'}
                        </button>
                      )}
                      {!edited && !isCore(teacher) && teacher.id !== currentTeacher?.id && (
                        <button onClick={() => startDelete(teacher)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[length:calc(11.5px*var(--ts))] font-medium text-bad hover:bg-bad-soft transition-colors">
                          <Trash2 size={12} /> {language === 'ko' ? '삭제' : 'Remove'}
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Delete confirmation modal */}
      {deleteConfirm && (
        <Overlay><div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[100]" onClick={() => { setDeleteConfirm(null); setDeleteStats(null) }}>
          <div className="bg-surface rounded-2xl shadow-2xl p-6 max-w-md w-full mx-4" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-2 mb-3">
              <AlertTriangle size={20} className="text-warn" />
              <h3 className="font-display text-[length:calc(22px*var(--ts))] leading-none text-ink">
                {language === 'ko' ? '교사 비활성화' : 'Deactivate teacher'}
              </h3>
            </div>
            <p className="text-[length:calc(13px*var(--ts))] text-text-secondary mb-3">
              {language === 'ko'
                ? `${deleteConfirm.name}을(를) 비활성화하시겠습니까? 이 작업은 로그인 목록에서 제거되지만 기록 데이터는 유지됩니다.`
                : `Deactivate ${deleteConfirm.name}? This removes them from login but preserves all historical data.`}
            </p>
            {deleteStats && (
              <div className="bg-warn-soft border border-warn/30 rounded-lg p-3 mb-4 text-[length:calc(12px*var(--ts))]">
                <p className="font-semibold text-warn mb-1">Associated data:</p>
                <p className="text-warn">{deleteStats.students} active students (will be unassigned)</p>
                <p className="text-warn">{deleteStats.logs} behavior logs</p>
                <p className="text-warn">{deleteStats.grades} grade entries</p>
              </div>
            )}
            <div className="flex gap-2">
              <button onClick={() => handleExportTeacherData(deleteConfirm)}
                className="flex-1 py-2 rounded-lg text-[length:calc(12px*var(--ts))] font-medium border border-border text-text-secondary hover:bg-surface-alt transition-colors">
                {language === 'ko' ? '데이터 다운로드' : 'Download data first'}
              </button>
              <button onClick={handleDelete} disabled={saving === deleteConfirm.id}
                className="flex-1 py-2 rounded-lg text-[length:calc(12px*var(--ts))] font-medium bg-bad text-white hover:opacity-90 transition-colors">
                {saving === deleteConfirm.id ? <Loader2 size={14} className="animate-spin mx-auto" /> : (language === 'ko' ? '비활성화' : 'Deactivate')}
              </button>
            </div>
            <button onClick={() => { setDeleteConfirm(null); setDeleteStats(null) }}
              className="w-full mt-2 py-2 rounded-lg text-[length:calc(12px*var(--ts))] text-text-tertiary hover:text-text-secondary transition-colors">
              {language === 'ko' ? '취소' : 'Cancel'}
            </button>
          </div>
        </div></Overlay>
      )}
    </div>
  )
}

function SemesterSection() {
  const { language, showToast, confirmDialog, currentTeacher, refreshSemesters } = useApp()
  const lang = language as 'en' | 'ko'
  // Only admin/Snapdragon may create, edit, or activate a semester. Everyone
  // else is pinned to whichever one they make active.
  const canManage = canManageSemesters(currentTeacher)
  const [semesters, setSemesters] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  const [newSem, setNewSem] = useState({ name: '', name_ko: '', academic_year: '2025-2026', type: 'spring' as string, start_date: '', end_date: '', midterm_cutoff_date: '', report_card_cutoff_date: '' })

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('semesters').select('*').order('start_date', { ascending: false })
      if (data) setSemesters(data)
      setLoading(false)
    })()
  }, [])

  const handleSave = async (sem: any) => {
    setSaving(sem.id)
    const { error } = await supabase.from('semesters').update({
      name: sem.name, name_ko: sem.name_ko, start_date: sem.start_date || null,
      end_date: sem.end_date || null, midterm_cutoff_date: sem.midterm_cutoff_date || null,
      report_card_cutoff_date: sem.report_card_cutoff_date || null,
      // Only sent once the column exists (supabase/migration-semester-curriculum-start.sql) or a date is set.
      ...('curriculum_start_date' in sem ? { curriculum_start_date: sem.curriculum_start_date || null } : {}),
    }).eq('id', sem.id)
    setSaving(null)
    if (error) showToast(/curriculum_start_date/.test(error.message) ? 'The curriculum start date needs a one-time database update: run supabase/migration-semester-curriculum-start.sql in the Supabase SQL Editor.' : `Error: ${error.message}`)
    else { showToast('Saved'); logActivity('settings', 'Semesters'); await refreshSemesters() }
  }

  // Exactly one semester may be active. Clearing the others has to compare
  // uuid-to-uuid: the old `.neq('id', 'none')` asked Postgres to parse 'none'
  // as a uuid, so that request failed and only the second one landed -- which
  // is how two semesters could end up marked active with no way back.
  const handleSetActive = async (id: string) => {
    setSaving(id)
    const { error: clearErr } = await supabase.from('semesters').update({ is_active: false }).neq('id', id)
    if (clearErr) { setSaving(null); showToast(`Error: ${clearErr.message}`); return }
    const { error } = await supabase.from('semesters').update({ is_active: true }).eq('id', id)
    setSaving(null)
    if (error) { showToast(`Error: ${error.message}`); return }
    setSemesters((prev: any) => prev.map((s: any) => ({ ...s, is_active: s.id === id })))
    logActivity('settings', `Active semester: ${semesters.find((s: any) => s.id === id)?.name || ''}`)
    // Repoint the rest of the app (and every other account on its next focus)
    // at the newly active semester.
    await refreshSemesters()
    showToast('Active semester updated — all accounts now default to it')
  }

  // Archiving only hides a semester from the pickers -- no data is touched.
  const handleToggleArchive = async (sem: any) => {
    const next = !sem.is_archived
    // Only block when this is the *last* active semester. If several are active
    // (from the bug above) archiving one is exactly how you dig yourself out.
    if (next && sem.is_active && activeCount <= 1) {
      showToast('Set another semester active before archiving this one')
      return
    }
    // An archived semester is hidden from every picker, so it must not stay
    // marked active -- otherwise the app is pinned to a semester nobody can see.
    const patch = next && sem.is_active ? { is_archived: true, is_active: false } : { is_archived: next }
    const { error } = await supabase.from('semesters').update(patch).eq('id', sem.id)
    if (error) { showToast(`Error: ${error.message}`); return }
    setSemesters((prev: any) => prev.map((s: any) => s.id === sem.id ? { ...s, ...patch } : s))
    await refreshSemesters()
    logActivity('settings', `Semester ${next ? 'archived' : 'restored'}: ${sem.name}`)
    showToast(next ? 'Semester archived -- hidden from pickers, data kept' : 'Semester restored')
  }

  const handleAdd = async () => {
    if (!newSem.name.trim()) return
    const { data, error } = await supabase.from('semesters').insert({
      name: newSem.name, name_ko: newSem.name_ko, academic_year: newSem.academic_year,
      type: newSem.type, start_date: newSem.start_date || null, end_date: newSem.end_date || null,
      // The same columns the edit form and the dashboard read.
      midterm_cutoff_date: newSem.midterm_cutoff_date || null,
      report_card_cutoff_date: newSem.report_card_cutoff_date || null, is_active: false,
    }).select().single()
    if (error) showToast(`Error: ${error.message}`)
    else { logActivity('settings', `Semester added: ${newSem.name}`); setSemesters((prev: any) => [data, ...prev]); setAdding(false); setNewSem({ name: '', name_ko: '', academic_year: '2025-2026', type: 'spring', start_date: '', end_date: '', midterm_cutoff_date: '', report_card_cutoff_date: '' }); showToast('Semester added') }
  }

  const handleDelete = async (id: string) => {
    // Check for linked data across all tables that reference semesters
    const [sg, ss, cm, as_] = await Promise.all([
      supabase.from('semester_grades').select('*', { count: 'exact', head: true }).eq('semester_id', id),
      supabase.from('summative_scores').select('*', { count: 'exact', head: true }).eq('semester_id', id),
      supabase.from('comments').select('*', { count: 'exact', head: true }).eq('semester_id', id),
      supabase.from('assessments').select('*', { count: 'exact', head: true }).eq('semester_id', id),
    ])
    const counts = {
      semester_grades: sg.count || 0,
      summative_scores: ss.count || 0,
      comments: cm.count || 0,
      assessments: as_.count || 0,
    }
    const total = Object.values(counts).reduce((a, b) => a + b, 0)

    const msg = total > 0
      ? `This semester has linked data:\n- ${counts.semester_grades} grade(s)\n- ${counts.summative_scores} summative score(s)\n- ${counts.comments} comment(s)\n- ${counts.assessments} assessment(s)\n\nAll linked data will be deleted. Continue?`
      : 'Delete this semester?'
    if (!await confirmDialog({ title: 'Delete this semester?', message: total > 0 ? msg : undefined, danger: true, confirmLabel: 'Delete' })) return

    // Delete all linked records first (order matters for FKs)
    if (counts.semester_grades > 0) await supabase.from('semester_grades').delete().eq('semester_id', id)
    if (counts.summative_scores > 0) await supabase.from('summative_scores').delete().eq('semester_id', id)
    if (counts.comments > 0) await supabase.from('comments').delete().eq('semester_id', id)
    if (counts.assessments > 0) await supabase.from('assessments').update({ semester_id: null }).eq('semester_id', id)

    // Also check monthly_behavior_grades
    await supabase.from('monthly_behavior_grades').delete().eq('semester_id', id).then(() => {})

    const { error } = await supabase.from('semesters').delete().eq('id', id)
    if (error) {
      showToast(`Could not delete: ${error.message}`)
    } else {
      setSemesters((prev: any) => prev.filter((s: any) => s.id !== id))
      await refreshSemesters()
      showToast('Deleted')
      logActivity('settings', `Semester deleted: ${semesters.find((s: any) => s.id === id)?.name || ''}`)
    }
  }

  const updateField = (id: string, field: string, value: any) => {
    setSemesters((prev: any) => prev.map((s: any) => s.id === id ? { ...s, [field]: value } : s))
  }

  // Check if a cutoff date has passed
  const isPast = (date: string | null) => {
    if (!date) return false
    return new Date(date) < new Date()
  }

  const archivedCount = semesters.filter((s: any) => s.is_archived).length
  const activeCount = semesters.filter((s: any) => s.is_active).length
  const visibleSemesters = !canManage
    // A teacher only ever sees the semester they are pinned to.
    ? semesters.filter((s: any) => s.is_active)
    : showArchived ? semesters : semesters.filter((s: any) => !s.is_archived)

  return (
    <div id="set-semesters" className="mb-10 scroll-mt-[140px]">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <CalendarDays size={18} className="text-ink-3" />
          <h3 className="font-display text-[length:calc(22px*var(--ts))] leading-none text-ink">{lang === 'ko' ? '학기 관리' : 'Semesters & cutoff dates'}</h3>
        </div>
        <div className="flex items-center gap-2">
          {canManage && archivedCount > 0 && (
            <button onClick={() => setShowArchived(!showArchived)}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[length:calc(12px*var(--ts))] font-medium border transition-all ${showArchived ? 'bg-surface-alt border-border text-text-primary' : 'bg-surface border-border text-text-secondary hover:bg-surface-alt'}`}>
              <Archive size={13} /> {lang === 'ko' ? `보관됨 (${archivedCount})` : `Archived (${archivedCount})`}
            </button>
          )}
          {canManage && (
            <button onClick={() => setAdding(!adding)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[length:calc(12px*var(--ts))] font-medium bg-accent text-white hover:bg-accent-hover">
              <Plus size={13} /> {lang === 'ko' ? '학기 추가' : 'Add semester'}
            </button>
          )}
        </div>
      </div>

      {!canManage && (
        <p className="text-[length:calc(11.5px*var(--ts))] text-text-tertiary mb-3">
          {lang === 'ko'
            ? '활성 학기는 관리자 또는 Snapdragon 계정만 설정할 수 있습니다.'
            : 'Only admin and Snapdragon accounts can set the active semester. Your account always follows whichever semester they make active.'}
        </p>
      )}

      {canManage && activeCount > 1 && (
        <div className="bg-bad-soft border border-bad/30 rounded-xl px-4 py-3 mb-4">
          <p className="text-[length:calc(12px*var(--ts))] text-bad leading-relaxed">
            <strong>{activeCount} semesters are marked active.</strong> Different screens can then disagree about
            which one they are showing, so grades from the wrong semester may appear. Click
            <strong> Keep only this active</strong> on the semester you actually want to fix it.
          </p>
        </div>
      )}

      {adding && canManage && (
        <div className="bg-accent-light border border-border rounded-xl p-4 mb-4 space-y-3">
          <div className="grid grid-cols-4 gap-3">
            <div><label className="text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold block mb-1">Name *</label>
              <input value={newSem.name} onChange={(e: any) => setNewSem({ ...newSem, name: e.target.value })} placeholder="e.g. Spring 2026" className="w-full px-2.5 py-1.5 border border-border rounded-lg text-[length:calc(12px*var(--ts))] outline-none focus:border-navy" /></div>
            <div><label className="text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold block mb-1">Name (Korean)</label>
              <input value={newSem.name_ko} onChange={(e: any) => setNewSem({ ...newSem, name_ko: e.target.value })} placeholder="2026 봄학기" className="w-full px-2.5 py-1.5 border border-border rounded-lg text-[length:calc(12px*var(--ts))] outline-none focus:border-navy" /></div>
            <div><label className="text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold block mb-1">Academic year</label>
              <input value={newSem.academic_year} onChange={(e: any) => setNewSem({ ...newSem, academic_year: e.target.value })} className="w-full px-2.5 py-1.5 border border-border rounded-lg text-[length:calc(12px*var(--ts))] outline-none focus:border-navy" /></div>
            <div><label className="text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold block mb-1">Type</label>
              <select value={newSem.type} onChange={(e: any) => setNewSem({ ...newSem, type: e.target.value })}
                className="w-full px-2.5 py-1.5 border border-border rounded-lg text-[length:calc(12px*var(--ts))] outline-none focus:border-navy">
                <option value="spring">Spring</option>
                <option value="fall">Fall</option>
                <option value="spring_mid">Spring midterm</option>
                <option value="spring_final">Spring final</option>
                <option value="fall_mid">Fall midterm</option>
                <option value="fall_final">Fall final</option>
              </select></div>
          </div>
          <div className="grid grid-cols-4 gap-3">
            <div><label className="text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold block mb-1">Start date</label>
              <input type="date" value={newSem.start_date} onChange={(e: any) => setNewSem({ ...newSem, start_date: e.target.value })} className="w-full px-2.5 py-1.5 border border-border rounded-lg text-[length:calc(12px*var(--ts))] outline-none focus:border-navy" /></div>
            <div><label className="text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold block mb-1">End date</label>
              <input type="date" value={newSem.end_date} onChange={(e: any) => setNewSem({ ...newSem, end_date: e.target.value })} className="w-full px-2.5 py-1.5 border border-border rounded-lg text-[length:calc(12px*var(--ts))] outline-none focus:border-navy" /></div>
            <div><label className="text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold block mb-1">Midterm cutoff</label>
              <input type="date" value={newSem.midterm_cutoff_date} onChange={(e: any) => setNewSem({ ...newSem, midterm_cutoff_date: e.target.value })} className="w-full px-2.5 py-1.5 border border-border rounded-lg text-[length:calc(12px*var(--ts))] outline-none focus:border-navy" /></div>
            <div><label className="text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold block mb-1">Report card cutoff</label>
              <input type="date" value={newSem.report_card_cutoff_date} onChange={(e: any) => setNewSem({ ...newSem, report_card_cutoff_date: e.target.value })} className="w-full px-2.5 py-1.5 border border-border rounded-lg text-[length:calc(12px*var(--ts))] outline-none focus:border-navy" /></div>
          </div>
          <div className="flex gap-2">
            <button onClick={handleAdd} className="px-4 py-1.5 rounded-lg text-[length:calc(12px*var(--ts))] font-medium bg-accent text-white hover:bg-accent-hover">Add</button>
            <button onClick={() => setAdding(false)} className="px-3 py-1.5 rounded-lg text-[length:calc(12px*var(--ts))] font-medium hover:bg-surface-alt">Cancel</button>
          </div>
        </div>
      )}

      <div className="border border-rule-2 rounded-md overflow-hidden">
        {loading ? (
          <Loading kind="quiet" rows={4} />
        ) : visibleSemesters.length === 0 ? (
          <div className="p-8 text-center text-text-tertiary text-sm">
            {semesters.length === 0 ? 'No semesters created yet.'
              : !canManage ? 'No semester is currently active. An admin needs to set one.'
              : 'All semesters are archived. Use the Archived button to show them.'}
          </div>
        ) : (
          <div className="divide-y divide-border">
            {visibleSemesters.map((sem: any) => (
              <div key={sem.id} className={`p-4 ${sem.is_archived ? 'opacity-60' : sem.is_active ? 'bg-good-soft/50' : ''}`}>
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <span className="text-[length:calc(14px*var(--ts))] font-semibold text-navy">{sem.name}</span>
                    {sem.name_ko && <span className="text-[length:calc(12px*var(--ts))] text-text-tertiary">{sem.name_ko}</span>}
                    {sem.is_active && <span className="text-[length:calc(11.5px*var(--ts))] bg-good-soft text-good px-2 py-0.5 rounded-full font-bold">Active</span>}
                    {sem.is_archived && <span className="text-[length:calc(11.5px*var(--ts))] bg-paper-3 text-ink-2 px-2 py-0.5 rounded-full font-bold">Archived</span>}
                  </div>
                  {canManage && (
                    <div className="flex items-center gap-2">
                      {!sem.is_archived && (!sem.is_active || activeCount > 1) && (
                        <button onClick={() => handleSetActive(sem.id)} disabled={saving === sem.id}
                          title={sem.is_active ? 'Make this the only active semester' : 'Make this the active semester for every account'}
                          className="text-[length:calc(11.5px*var(--ts))] px-2 py-1 rounded-lg border border-rule-2 text-ink-2 hover:text-ink hover:border-ink-3 font-medium disabled:opacity-50">
                          {sem.is_active ? 'Keep only this active' : 'Set active'}
                        </button>
                      )}
                      <button onClick={() => handleToggleArchive(sem)}
                        title={sem.is_archived ? 'Restore to semester pickers' : 'Hide from semester pickers (keeps all data)'}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[length:calc(11.5px*var(--ts))] font-medium bg-surface-alt text-text-secondary hover:bg-border">
                        {sem.is_archived ? <><ArchiveRestore size={10} /> Restore</> : <><Archive size={10} /> Archive</>}
                      </button>
                      <button onClick={() => handleSave(sem)} disabled={saving === sem.id}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[length:calc(11.5px*var(--ts))] font-medium bg-accent text-white hover:bg-accent-hover">
                        {saving === sem.id ? <Loader2 size={10} className="animate-spin" /> : <Save size={10} />} Save
                      </button>
                      <button onClick={() => handleDelete(sem.id)} className="p-1 rounded hover:bg-bad-soft text-text-tertiary hover:text-bad"><Trash2 size={13} /></button>
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-4 gap-3">
                  <div><label className="text-[length:calc(12px*var(--ts))] text-ink-2 font-semibold block mb-1">Start date</label>
                    <input type="date" value={sem.start_date || ''} onChange={(e: any) => updateField(sem.id, 'start_date', e.target.value)}
                      disabled={!canManage}
                      className="w-full px-2.5 py-1.5 border border-border rounded-lg text-[length:calc(12px*var(--ts))] outline-none focus:border-navy disabled:bg-surface-alt disabled:text-text-secondary" /></div>
                  <div><label className="text-[length:calc(12px*var(--ts))] text-ink-2 font-semibold block mb-1">End date</label>
                    <input type="date" value={sem.end_date || ''} onChange={(e: any) => updateField(sem.id, 'end_date', e.target.value)}
                      disabled={!canManage}
                      className="w-full px-2.5 py-1.5 border border-border rounded-lg text-[length:calc(12px*var(--ts))] outline-none focus:border-navy disabled:bg-surface-alt disabled:text-text-secondary" /></div>
                  <div>
                    <label className="text-[length:calc(12px*var(--ts))] font-semibold block mb-1" style={{ color: isPast(sem.midterm_cutoff_date) ? '#dc2626' : '#94a3b8' }}>
                      Midterm cutoff {isPast(sem.midterm_cutoff_date) && <span className="text-[length:calc(11.5px*var(--ts))] bg-bad-soft text-bad px-1.5 py-0.5 rounded-full ml-1">Locked</span>}
                    </label>
                    <input type="date" value={sem.midterm_cutoff_date || ''} onChange={(e: any) => updateField(sem.id, 'midterm_cutoff_date', e.target.value)}
                      disabled={!canManage}
                      className="w-full px-2.5 py-1.5 border border-border rounded-lg text-[length:calc(12px*var(--ts))] outline-none focus:border-navy disabled:bg-surface-alt disabled:text-text-secondary" /></div>
                  <div>
                    <label className="text-[length:calc(12px*var(--ts))] font-semibold block mb-1" style={{ color: isPast(sem.report_card_cutoff_date) ? '#dc2626' : '#94a3b8' }}>
                      Report card cutoff {isPast(sem.report_card_cutoff_date) && <span className="text-[length:calc(11.5px*var(--ts))] bg-bad-soft text-bad px-1.5 py-0.5 rounded-full ml-1">Locked</span>}
                    </label>
                    <input type="date" value={sem.report_card_cutoff_date || ''} onChange={(e: any) => updateField(sem.id, 'report_card_cutoff_date', e.target.value)}
                      disabled={!canManage}
                      className="w-full px-2.5 py-1.5 border border-border rounded-lg text-[length:calc(12px*var(--ts))] outline-none focus:border-navy disabled:bg-surface-alt disabled:text-text-secondary" /></div>
                </div>
                <div className="grid grid-cols-4 gap-3 mt-3">
                  <div><label className="text-[length:calc(12px*var(--ts))] text-ink-2 font-semibold block mb-1">Curriculum starts</label>
                    <input type="date" value={sem.curriculum_start_date || ''} onChange={(e: any) => updateField(sem.id, 'curriculum_start_date', e.target.value)}
                      disabled={!canManage} min={sem.start_date || undefined} max={sem.end_date || undefined}
                      className="w-full px-2.5 py-1.5 border border-border rounded-lg text-[length:calc(12px*var(--ts))] outline-none focus:border-navy disabled:bg-surface-alt disabled:text-text-secondary" /></div>
                  <p className="col-span-3 self-end text-[length:calc(11.5px*var(--ts))] text-text-tertiary pb-1.5">Optional. When the books start after level testing; the curriculum plans leave the weeks before it empty. Blank means the books start with the term.</p>
                </div>
                <p className="text-[length:calc(11.5px*var(--ts))] text-text-tertiary mt-2">Grades entered before the midterm cutoff count toward progress reports. All grades in the semester count toward the final report card. Grades auto-lock after each cutoff date.</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function ProgramBenchmarksSection() {
  const { language, showToast, currentTeacher } = useApp()
  const isAdmin = currentTeacher?.role === 'admin'
  const teacherClass = currentTeacher?.role === 'teacher' ? currentTeacher?.english_class : null
  const canEdit = (cls: string) => isAdmin || teacherClass === cls
  const [benchmarks, setBenchmarks] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [selectedGrade, setSelectedGrade] = useState(1)

  const GRADES = [1, 2, 3, 4, 5]
  const CLASSES: EnglishClass[] = ['Lily', 'Camellia', 'Daisy', 'Sunflower', 'Marigold', 'Snapdragon']

  // Default benchmarks: grade x class (realistic ELL targets)
  const defaultBenchmarks: any[] = []
  const defaults: Record<number, Record<string, any>> = {
    1: {
      Lily:       { cwpm_mid: 5,   cwpm_end: 15,  lexile_min: 0,   lexile_max: 50,  notes: 'Letter recognition, initial sounds' },
      Camellia:   { cwpm_mid: 12,  cwpm_end: 25,  lexile_min: 0,   lexile_max: 100, notes: 'CVC blending, HFW sets 1-2' },
      Daisy:      { cwpm_mid: 20,  cwpm_end: 40,  lexile_min: 50,  lexile_max: 200, notes: 'Simple decodable readers' },
      Sunflower:  { cwpm_mid: 30,  cwpm_end: 55,  lexile_min: 100, lexile_max: 300, notes: 'Short sentences, basic fluency' },
      Marigold:   { cwpm_mid: 45,  cwpm_end: 70,  lexile_min: 200, lexile_max: 400, notes: 'Paragraph reading, comprehension' },
      Snapdragon: { cwpm_mid: 60,  cwpm_end: 90,  lexile_min: 300, lexile_max: 550, notes: 'Independent reading, inference' },
    },
    2: {
      Lily:       { cwpm_mid: 8,   cwpm_end: 20,  lexile_min: 0,   lexile_max: 75,  notes: 'Letter-sound relationships' },
      Camellia:   { cwpm_mid: 20,  cwpm_end: 35,  lexile_min: 50,  lexile_max: 150, notes: 'CVC mastery, digraphs starting' },
      Daisy:      { cwpm_mid: 30,  cwpm_end: 50,  lexile_min: 100, lexile_max: 300, notes: 'Decodable chapter books' },
      Sunflower:  { cwpm_mid: 45,  cwpm_end: 70,  lexile_min: 200, lexile_max: 400, notes: 'Developing comprehension' },
      Marigold:   { cwpm_mid: 60,  cwpm_end: 90,  lexile_min: 350, lexile_max: 550, notes: 'Chapter books, varied genres' },
      Snapdragon: { cwpm_mid: 80,  cwpm_end: 110, lexile_min: 500, lexile_max: 700, notes: 'Complex texts, analysis' },
    },
    3: {
      Lily:       { cwpm_mid: 10,  cwpm_end: 25,  lexile_min: 0,   lexile_max: 100, notes: 'Basic decoding, HFW' },
      Camellia:   { cwpm_mid: 25,  cwpm_end: 45,  lexile_min: 50,  lexile_max: 200, notes: 'Blends, digraphs, short vowels' },
      Daisy:      { cwpm_mid: 40,  cwpm_end: 65,  lexile_min: 150, lexile_max: 350, notes: 'Fluency building, expression' },
      Sunflower:  { cwpm_mid: 55,  cwpm_end: 80,  lexile_min: 300, lexile_max: 500, notes: 'Nonfiction, text features' },
      Marigold:   { cwpm_mid: 75,  cwpm_end: 105, lexile_min: 450, lexile_max: 650, notes: 'Independent chapter books' },
      Snapdragon: { cwpm_mid: 95,  cwpm_end: 130, lexile_min: 600, lexile_max: 800, notes: 'Complex comprehension, writing' },
    },
    4: {
      Lily:       { cwpm_mid: 12,  cwpm_end: 28,  lexile_min: 0,   lexile_max: 100, notes: 'Phonics foundations, decoding' },
      Camellia:   { cwpm_mid: 28,  cwpm_end: 50,  lexile_min: 75,  lexile_max: 250, notes: 'Multi-syllable words starting' },
      Daisy:      { cwpm_mid: 45,  cwpm_end: 70,  lexile_min: 200, lexile_max: 400, notes: 'Fluency and expression' },
      Sunflower:  { cwpm_mid: 65,  cwpm_end: 90,  lexile_min: 350, lexile_max: 550, notes: 'Content-area reading' },
      Marigold:   { cwpm_mid: 85,  cwpm_end: 115, lexile_min: 500, lexile_max: 700, notes: 'Novel studies, critical thinking' },
      Snapdragon: { cwpm_mid: 105, cwpm_end: 140, lexile_min: 650, lexile_max: 900, notes: 'Advanced comprehension, debate' },
    },
    5: {
      Lily:       { cwpm_mid: 15,  cwpm_end: 30,  lexile_min: 0,   lexile_max: 100, notes: 'Still building letter-sound, basic decoding' },
      Camellia:   { cwpm_mid: 30,  cwpm_end: 55,  lexile_min: 100, lexile_max: 300, notes: 'Blends, vowel teams, HFW mastery' },
      Daisy:      { cwpm_mid: 50,  cwpm_end: 75,  lexile_min: 250, lexile_max: 450, notes: 'Paragraph-level fluency' },
      Sunflower:  { cwpm_mid: 70,  cwpm_end: 100, lexile_min: 400, lexile_max: 600, notes: 'Nonfiction, academic vocab' },
      Marigold:   { cwpm_mid: 90,  cwpm_end: 120, lexile_min: 550, lexile_max: 750, notes: 'Complex texts, essay writing' },
      Snapdragon: { cwpm_mid: 115, cwpm_end: 150, lexile_min: 700, lexile_max: 950, notes: 'Near grade-level, advanced analysis' },
    },
  }

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('class_benchmarks').select('*').order('display_order')
      if (data && data.length > 0) {
        setBenchmarks(data)
      } else {
        // Generate defaults for all grade x class combos
        const all: any[] = []
        let order = 0
        for (const g of GRADES) {
          for (const c of CLASSES) {
            const d = defaults[g]?.[c] || { cwpm_mid: 0, cwpm_end: 0, lexile_min: 0, lexile_max: 0, notes: '' }
            all.push({ ...d, grade: g, english_class: c, id: `temp_${order}`, display_order: order })
            order++
          }
        }
        setBenchmarks(all)
      }
      setLoading(false)
    })()
  }, [])

  const getBenchmark = (grade: number, cls: string) => {
    return benchmarks.find((b) => b.grade === grade && b.english_class === cls)
  }

  const updateBenchmark = (grade: number, cls: string, field: string, value: any) => {
    setBenchmarks((prev) => prev.map((b) =>
      b.grade === grade && b.english_class === cls ? { ...b, [field]: value } : b
    ))
  }

  const handleSave = async () => {
    setSaving(true)
    await supabase.from('class_benchmarks').delete().gte('display_order', 0)
    const toInsert = benchmarks.map((b, i) => ({
      grade: Number(b.grade),
      english_class: b.english_class,
      cwpm_mid: Number(b.cwpm_mid) || 0,
      cwpm_end: Number(b.cwpm_end) || 0,
      lexile_min: Number(b.lexile_min) || 0,
      lexile_max: Number(b.lexile_max) || 0,
      reading_level: '',
      notes: b.notes || '',
      display_order: i,
    }))
    const { error } = await supabase.from('class_benchmarks').insert(toInsert)
    setSaving(false)
    if (error) showToast(`Error: ${error.message}`)
    else { showToast('Benchmarks saved'); logActivity('settings', 'Program benchmarks') }
    const { data } = await supabase.from('class_benchmarks').select('*').order('display_order')
    if (data) setBenchmarks(data)
  }

  const gradeData = CLASSES.map((cls) => getBenchmark(selectedGrade, cls)).filter(Boolean)

  if (loading) return <Loading kind="quiet" rows={4} />

  return (
    <div id="set-benchmarks" className="mb-10 scroll-mt-[140px]">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Target size={18} className="text-ink-3" />
          <div>
            <h3 className="font-display text-[length:calc(22px*var(--ts))] leading-none text-ink">Program benchmarks</h3>
            <p className="text-[length:calc(12px*var(--ts))] text-ink-3 mt-1">CWPM and Lexile targets per grade and class. Visible to all teachers.</p>
          </div>
        </div>
        {(isAdmin || teacherClass) && (
          <button onClick={handleSave} disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-[length:calc(12px*var(--ts))] font-medium bg-accent text-white hover:bg-accent-hover disabled:opacity-40">
            {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Save benchmarks
          </button>
        )}
      </div>

      {/* Grade tabs */}
      <div className="flex gap-1 mb-3">
        {GRADES.map((g) => (
          <button key={g} onClick={() => setSelectedGrade(g)}
            className={`px-4 py-2 rounded-lg text-[length:calc(13px*var(--ts))] font-semibold transition-all ${
              selectedGrade === g ? 'bg-navy text-white' : 'bg-surface-alt text-text-secondary hover:bg-surface-alt/80'
            }`}>
            Grade {g}
          </button>
        ))}
      </div>

      <div className="border border-rule-2 rounded-md overflow-hidden">
        <table className="w-full text-[length:calc(12px*var(--ts))]">
          <thead>
            <tr className="bg-paper-2">
              <th className="text-left px-4 py-2.5 text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold">Class</th>
              <th className="text-center px-3 py-2.5 text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold" title="Expected reading fluency by mid-semester">CWPM mid <span className="text-text-tertiary block text-[length:calc(11.5px*var(--ts))]">mid-semester target</span></th>
              <th className="text-center px-3 py-2.5 text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold" title="Target reading fluency by end of semester">CWPM end <span className="text-text-tertiary block text-[length:calc(11.5px*var(--ts))]">end-semester target</span></th>
              <th className="text-center px-3 py-2.5 text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold">Lexile range</th>
              <th className="text-left px-3 py-2.5 text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold min-w-[200px]">Focus / WIDA notes</th>
            </tr>
          </thead>
          <tbody>
            {CLASSES.map((cls) => {
              const b = getBenchmark(selectedGrade, cls)
              if (!b) return null
              const editable = canEdit(cls)
              return (
                <tr key={cls} className="border-t border-border">
                  <td className="px-4 py-2.5">
                    <span className="font-semibold text-[length:calc(13px*var(--ts))] px-2 py-0.5 rounded" style={{ backgroundColor: classToColor(cls), color: classToTextColor(cls) }}>
                      {cls}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    {editable ? (
                      <input type="number" value={b.cwpm_mid} onChange={(e: any) => updateBenchmark(selectedGrade, cls, 'cwpm_mid', e.target.value)}
                        className="w-16 px-2 py-1 border border-border rounded text-center text-[length:calc(12px*var(--ts))] outline-none focus:border-navy" />
                    ) : <span className="font-bold text-navy">{b.cwpm_mid}</span>}
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    {editable ? (
                      <input type="number" value={b.cwpm_end} onChange={(e: any) => updateBenchmark(selectedGrade, cls, 'cwpm_end', e.target.value)}
                        className="w-16 px-2 py-1 border border-border rounded text-center text-[length:calc(12px*var(--ts))] outline-none focus:border-navy" />
                    ) : <span className="font-bold text-navy">{b.cwpm_end}</span>}
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    {editable ? (
                      <span className="flex items-center justify-center gap-1">
                        <input type="number" value={b.lexile_min} onChange={(e: any) => updateBenchmark(selectedGrade, cls, 'lexile_min', e.target.value)}
                          className="w-14 px-1.5 py-1 border border-border rounded text-center text-[length:calc(11.5px*var(--ts))] outline-none focus:border-navy" />
                        <span className="text-text-tertiary">-</span>
                        <input type="number" value={b.lexile_max} onChange={(e: any) => updateBenchmark(selectedGrade, cls, 'lexile_max', e.target.value)}
                          className="w-14 px-1.5 py-1 border border-border rounded text-center text-[length:calc(11.5px*var(--ts))] outline-none focus:border-navy" />
                        <span className="text-[length:calc(11.5px*var(--ts))] text-text-tertiary">L</span>
                      </span>
                    ) : <span className="text-text-secondary">{b.lexile_min}-{b.lexile_max}L</span>}
                  </td>
                  <td className="px-3 py-2.5">
                    {editable ? (
                      <textarea value={b.notes} onChange={(e: any) => updateBenchmark(selectedGrade, cls, 'notes', e.target.value)}
                        rows={2}
                        className="w-full px-2 py-1.5 border border-border rounded text-[length:calc(11.5px*var(--ts))] outline-none focus:border-navy resize-y min-h-[48px]"
                        placeholder="Focus areas, WIDA levels, standards..." />
                    ) : <span className="text-text-tertiary text-[length:calc(11.5px*var(--ts))] whitespace-pre-wrap">{b.notes}</span>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="text-[length:calc(11.5px*var(--ts))] text-text-tertiary mt-2"><strong>CWPM Mid</strong> = expected correct words per minute by mid-semester (used as "Approaching" threshold). <strong>CWPM End</strong> = target fluency by end of semester (used as "Proficient" threshold). These are realistic ELL program targets, not native-speaker norms. Benchmarks appear in Reading Fluency, Leveling, and Report Cards. Admin and class teachers can edit.</p>
    </div>
  )
}

function ClassManagementSection() {
  const { showToast, language, confirmDialog } = useApp()
  const [classes, setClasses] = useState<{ english_class: string; count: number }[]>([])
  const [loading, setLoading] = useState(true)
  const [deleting, setDeleting] = useState<string | null>(null)

  useEffect(() => {
    (async () => {
      // Get all distinct classes with student counts
      const { data } = await supabase.from('students').select('english_class').eq('is_active', true)
      if (data) {
        const counts: Record<string, number> = {}
        data.forEach((s: any) => { counts[s.english_class] = (counts[s.english_class] || 0) + 1 })
        const all = ENGLISH_CLASSES.map(cls => ({ english_class: cls, count: counts[cls] || 0 }))
        setClasses(all)
      }
      setLoading(false)
    })()
  }, [])

  const handleDeleteClass = async (cls: string) => {
    if (ENGLISH_CLASSES.includes(cls as EnglishClass)) {
      showToast('Cannot delete core program classes (Lily-Snapdragon)')
      return
    }
    const classData = classes.find(c => c.english_class === cls)
    if (classData && classData.count > 0) {
      if (!await confirmDialog({ title: `Delete class "${cls}"?`, message: `${classData.count} active student(s) will be deactivated. This cannot be undone.`, danger: true, confirmLabel: 'Delete class' })) return
    } else {
      if (!await confirmDialog({ title: `Delete class "${cls}"?`, message: 'Students will be deactivated. Their grades, attendance and behavior logs are kept.', danger: true, confirmLabel: 'Delete class' })) return
    }
    setDeleting(cls)
    // Deactivate students in this class
    const { error } = await supabase.from('students').update({ is_active: false }).eq('english_class', cls)
    if (error) { showToast(`Error: ${error.message}`); setDeleting(null); return }
    // Remove benchmarks for this class
    await supabase.from('class_benchmarks').delete().eq('english_class', cls)
    setClasses(prev => prev.filter(c => c.english_class !== cls))
    setDeleting(null)
    logActivity('settings', `Class deleted: ${cls} (its students deactivated)`)
    showToast(`Class "${cls}" deleted and students deactivated`)
  }

  if (loading) return <Loading kind="quiet" rows={4} />

  return (
    <div id="set-classes" className="mb-10 scroll-mt-[140px]">
      <div className="flex items-center gap-2 mb-4">
        <AlertTriangle size={18} className="text-warn" />
        <div>
          <h3 className="font-display text-[length:calc(22px*var(--ts))] leading-none text-ink">Class management</h3>
          <p className="text-[length:calc(12px*var(--ts))] text-ink-3 mt-1">Delete non-core classes. Core classes (Lily-Snapdragon) cannot be deleted.</p>
        </div>
      </div>
      <div className="border border-rule-2 rounded-md overflow-hidden">
        <table className="w-full text-[length:calc(13px*var(--ts))]">
          <thead>
            <tr className="bg-paper-2">
              <th className="text-left px-4 py-2.5 text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold">Class</th>
              <th className="text-center px-4 py-2.5 text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold">Students</th>
              <th className="text-right px-4 py-2.5 text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody>
            {classes.map(cls => {
              const isCore = ENGLISH_CLASSES.includes(cls.english_class as EnglishClass)
              return (
                <tr key={cls.english_class} className="border-t border-border">
                  <td className="px-4 py-2.5">
                    <span className="font-semibold text-[length:calc(13px*var(--ts))] px-2 py-0.5 rounded" style={{ backgroundColor: classToColor(cls.english_class as EnglishClass), color: classToTextColor(cls.english_class as EnglishClass) }}>
                      {cls.english_class}
                    </span>
                    {isCore && <span className="text-[length:calc(11.5px*var(--ts))] text-text-tertiary ml-2">Core</span>}
                  </td>
                  <td className="text-center px-4 py-2.5 font-medium">{cls.count}</td>
                  <td className="text-right px-4 py-2.5">
                    {!isCore ? (
                      <button onClick={() => handleDeleteClass(cls.english_class)} disabled={deleting === cls.english_class}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[length:calc(11.5px*var(--ts))] font-medium text-bad hover:bg-bad-soft disabled:opacity-40">
                        {deleting === cls.english_class ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />} Delete
                      </button>
                    ) : <span className="text-[length:calc(11.5px*var(--ts))] text-text-tertiary">Protected</span>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function AssessmentWeightsSection() {
  const { currentTeacher, showToast } = useApp()
  const isAdmin = currentTeacher?.role === 'admin' || currentTeacher?.is_head_teacher
  // Keys are "grade" for global defaults, "grade-Class" for class-specific overrides
  const [weights, setWeights] = useState<Record<string, Record<AssessmentType, number>>>({})
  const [saving, setSaving] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [showClassOverrides, setShowClassOverrides] = useState(false)

  useEffect(() => {
    ;(async () => {
      const { data } = await supabase.from('app_settings').select('value').eq('key', 'assessment_weights').single()
      if (data?.value) {
        try { setWeights(JSON.parse(data.value)) } catch {}
      }
      // Initialize default weights for any missing grades
      setWeights(prev => {
        const merged = { ...prev }
        for (const g of [1, 2, 3, 4, 5]) {
          if (!merged[String(g)]) merged[String(g)] = DEFAULT_WEIGHTS[g]
        }
        return merged
      })
      setLoaded(true)
    })()
  }, [])

  const handleSave = async () => {
    setSaving(true)
    await supabase.from('app_settings').upsert({ key: 'assessment_weights', value: JSON.stringify(weights) }, { onConflict: 'key' })
    invalidateAssessmentWeights()
    setSaving(false)
    showToast('Assessment weights saved')
    logActivity('settings', 'Assessment weights')
  }

  const getWeight = (key: string): Record<AssessmentType, number> => {
    return weights[key] || DEFAULT_WEIGHTS[Number(key.split('-')[0])] || { formative: 33, summative: 34, performance_task: 33 }
  }

  const update = (key: string, type: AssessmentType, val: number) => {
    setWeights(prev => ({ ...prev, [key]: { ...getWeight(key), [type]: val } }))
  }

  if (!loaded) return null

  const typeLabels: Record<AssessmentType, string> = {
    formative: 'Formative',
    summative: 'Summative',
    performance_task: 'Performance task',
  }
  const typeDescs: Record<AssessmentType, string> = {
    formative: 'Quizzes, exit tickets, classwork, homework, participation',
    summative: 'End-of-unit tests, midterms, finals',
    performance_task: 'Projects, presentations, portfolios, writing tasks',
  }

  const classes: EnglishClass[] = ['Lily', 'Camellia', 'Daisy', 'Sunflower', 'Marigold', 'Snapdragon']

  return (
    <div id="set-weights" className="mb-10 scroll-mt-[140px]">
      <div className="border-t border-rule-2 pt-5">
        <div className="flex items-center gap-3 mb-2">
          <Scale size={18} className="text-ink-3" />
          <div className="flex-1">
            <h3 className="font-display text-[length:calc(22px*var(--ts))] leading-none text-ink">Assessment weights</h3>
            <p className="text-[length:calc(12px*var(--ts))] text-text-secondary">How formative, summative, and performance task grades are weighted. Weights must sum to 100%.</p>
          </div>
        </div>

        {/* Category descriptions */}
        <div className="grid grid-cols-3 gap-2 mb-4 mt-3">
          {(['formative', 'summative', 'performance_task'] as AssessmentType[]).map(type => (
            <div key={type} className="bg-surface-alt/50 rounded-lg px-3 py-2">
              <p className="text-[length:calc(11.5px*var(--ts))] font-semibold text-navy">{typeLabels[type]}</p>
              <p className="text-[length:calc(11.5px*var(--ts))] text-text-tertiary mt-0.5">{typeDescs[type]}</p>
            </div>
          ))}
        </div>

        {/* Grade-level defaults */}
        <p className="text-[length:calc(12px*var(--ts))] text-ink-2 font-semibold mb-2">Default weights by grade</p>
        <div className="space-y-2">
          {[1, 2, 3, 4, 5].map(grade => {
            const key = String(grade)
            const w = getWeight(key)
            const total = w.formative + w.summative + w.performance_task
            const isValid = total === 100
            return (
              <div key={grade} className={`flex items-center gap-4 px-4 py-2.5 rounded-lg border ${isValid ? 'border-border bg-surface-alt/30' : 'border-bad/40 bg-bad-soft/30'}`}>
                <span className="text-[length:calc(13px*var(--ts))] font-bold text-navy w-16">Grade {grade}</span>
                {(['formative', 'summative', 'performance_task'] as AssessmentType[]).map(type => (
                  <div key={type} className="flex items-center gap-1.5">
                    <label className="text-[length:calc(11.5px*var(--ts))] text-text-secondary w-20">{typeLabels[type]}</label>
                    {isAdmin ? (
                      <input type="number" min={0} max={100} value={w[type]}
                        onChange={e => update(key, type, Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                        className="w-14 px-2 py-1 border border-border rounded-lg text-center text-[length:calc(12px*var(--ts))] outline-none focus:border-navy" />
                    ) : (
                      <span className="text-[length:calc(13px*var(--ts))] font-semibold text-navy w-14 text-center">{w[type]}%</span>
                    )}
                  </div>
                ))}
                <span className={`text-[length:calc(11.5px*var(--ts))] font-medium ml-auto ${isValid ? 'text-good' : 'text-bad'}`}>
                  {total}%{!isValid && ' (must be 100)'}
                </span>
              </div>
            )
          })}
        </div>

        {/* Class-specific overrides */}
        <div className="mt-4">
          <button onClick={() => setShowClassOverrides(!showClassOverrides)}
            className="text-[length:calc(11.5px*var(--ts))] font-medium text-navy hover:underline flex items-center gap-1">
            <ChevronDown size={12} className={`transition-transform ${showClassOverrides ? 'rotate-180' : ''}`} />
            {showClassOverrides ? 'Hide' : 'Show'} class-specific overrides
          </button>
          <p className="text-[length:calc(11.5px*var(--ts))] text-text-tertiary mt-1">Override weights for specific class+grade combos (e.g. Lily Grade 1 vs Snapdragon Grade 1)</p>
        </div>

        {showClassOverrides && (
          <div className="mt-3 space-y-4">
            {[1, 2, 3, 4, 5].map(grade => (
              <div key={grade}>
                <p className="text-[length:calc(11.5px*var(--ts))] font-semibold text-navy mb-1.5">Grade {grade} — Class overrides</p>
                <div className="space-y-1.5">
                  {classes.map(cls => {
                    const key = `${grade}-${cls}`
                    const hasOverride = !!weights[key]
                    const w = hasOverride ? getWeight(key) : getWeight(String(grade))
                    const total = w.formative + w.summative + w.performance_task
                    const isValid = total === 100
                    return (
                      <div key={cls} className={`flex items-center gap-3 px-3 py-2 rounded-lg border ${!hasOverride ? 'border-border/50 bg-surface-alt/20 opacity-60' : isValid ? 'border-border bg-surface-alt/30' : 'border-bad/40 bg-bad-soft/30'}`}>
                        <span className="text-[length:calc(11.5px*var(--ts))] font-medium w-24" style={{ color: classToTextColor(cls as EnglishClass) }}>{cls}</span>
                        {(['formative', 'summative', 'performance_task'] as AssessmentType[]).map(type => (
                          <div key={type} className="flex items-center gap-1">
                            <label className="text-[length:calc(11.5px*var(--ts))] text-text-tertiary w-14">{typeLabels[type]}</label>
                            {isAdmin ? (
                              <input type="number" min={0} max={100} value={hasOverride ? w[type] : ''}
                                placeholder={String(getWeight(String(grade))[type])}
                                onChange={e => {
                                  const val = Number(e.target.value)
                                  if (e.target.value === '' && !weights[key]) return
                                  if (e.target.value === '') {
                                    // Clear override
                                    setWeights(prev => { const n = { ...prev }; delete n[key]; return n })
                                  } else {
                                    // Set or create override
                                    const base = getWeight(String(grade))
                                    if (!weights[key]) {
                                      setWeights(prev => ({ ...prev, [key]: { ...base, [type]: Math.max(0, Math.min(100, val || 0)) } }))
                                    } else {
                                      update(key, type, Math.max(0, Math.min(100, val || 0)))
                                    }
                                  }
                                }}
                                className="w-12 px-1.5 py-1 border border-border rounded text-center text-[length:calc(11.5px*var(--ts))] outline-none focus:border-navy" />
                            ) : (
                              <span className="text-[length:calc(11.5px*var(--ts))] font-medium w-12 text-center">{hasOverride ? w[type] + '%' : '—'}</span>
                            )}
                          </div>
                        ))}
                        {hasOverride && <span className={`text-[length:calc(11.5px*var(--ts))] font-medium ml-auto ${isValid ? 'text-good' : 'text-bad'}`}>{total}%</span>}
                        {!hasOverride && <span className="text-[length:calc(11.5px*var(--ts))] text-text-tertiary ml-auto italic">using default</span>}
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        {isAdmin && (
          <div className="flex justify-end mt-4">
            <button onClick={handleSave} disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-[length:calc(12px*var(--ts))] font-medium bg-accent text-white hover:bg-accent-hover disabled:opacity-40">
              {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />} Save weights
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function SchoolInfoSection() {
  const { language, showToast } = useApp()
  const [settings, setSettings] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    async function load() {
      const { data } = await supabase.from('school_settings').select('*').limit(1).single()
      if (data) setSettings(data)
      setLoading(false)
    }
    load()
  }, [])

  const handleSave = async () => {
    if (!settings) return
    setSaving(true)
    const { error } = await supabase
      .from('school_settings')
      .update({
        principal_name: settings.principal_name,
        principal_name_ko: settings.principal_name_ko,
        team_manager: settings.team_manager,
        academic_year: settings.academic_year,
        program_subtitle: settings.program_subtitle,
      })
      .eq('id', settings.id)

    if (error) showToast(`Error: ${error.message}`)
    else { showToast(language === 'ko' ? '설정이 저장되었습니다' : 'Settings saved'); logActivity('settings', 'School information') }
    setSaving(false)
  }

  if (loading) return <Loading kind="quiet" rows={4} />
  if (!settings) return null

  return (
    <div id="set-school" className="mb-10 scroll-mt-[140px]">
      <div className="flex items-center gap-2 mb-4">
        <School size={18} className="text-ink-3" />
        <h3 className="font-display text-[length:calc(22px*var(--ts))] leading-none text-ink">
          {language === 'ko' ? '학교 정보' : 'School information'}
        </h3>
      </div>

      <div className="border-t border-rule-2 pt-5">
        <div className="grid grid-cols-2 gap-4 mb-4">
          <div>
            <label className="text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold block mb-1">
              {language === 'ko' ? '교장 선생님' : 'Principal'}
            </label>
            <input value={settings.principal_name || ''} onChange={(e: any) => setSettings({ ...settings, principal_name: e.target.value })}
              className="w-full px-3 py-2 border border-border rounded-lg text-[length:calc(13px*var(--ts))] outline-none focus:border-navy" />
          </div>
          <div>
            <label className="text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold block mb-1">
              {language === 'ko' ? '교장 선생님 (한글)' : 'Principal (Korean)'}
            </label>
            <input value={settings.principal_name_ko || ''} onChange={(e: any) => setSettings({ ...settings, principal_name_ko: e.target.value })}
              className="w-full px-3 py-2 border border-border rounded-lg text-[length:calc(13px*var(--ts))] outline-none focus:border-navy" />
          </div>
          <div>
            <label className="text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold block mb-1">
              {language === 'ko' ? '팀 매니저' : 'Team manager'}
            </label>
            <input value={settings.team_manager || ''} onChange={(e: any) => setSettings({ ...settings, team_manager: e.target.value })}
              className="w-full px-3 py-2 border border-border rounded-lg text-[length:calc(13px*var(--ts))] outline-none focus:border-navy" />
          </div>
          <div>
            <label className="text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold block mb-1">
              {language === 'ko' ? '학년도' : 'Academic year'}
            </label>
            <input value={settings.academic_year || ''} onChange={(e: any) => setSettings({ ...settings, academic_year: e.target.value })}
              className="w-full px-3 py-2 border border-border rounded-lg text-[length:calc(13px*var(--ts))] outline-none focus:border-navy" />
          </div>
          <div className="col-span-2">
            <label className="text-[length:calc(12px*var(--ts))] text-text-secondary font-semibold block mb-1">
              {language === 'ko' ? '프로그램 부제' : 'Program subtitle'}
            </label>
            <input value={settings.program_subtitle || ''} onChange={(e: any) => setSettings({ ...settings, program_subtitle: e.target.value })}
              className="w-full px-3 py-2 border border-border rounded-lg text-[length:calc(13px*var(--ts))] outline-none focus:border-navy" />
          </div>
        </div>
        <button onClick={handleSave} disabled={saving}
          className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg text-[length:calc(13px*var(--ts))] font-medium bg-accent text-white hover:bg-accent-hover disabled:opacity-40">
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
          {language === 'ko' ? '저장' : 'Save changes'}
        </button>
      </div>
    </div>
  )
}

// ─── Schedule rules: which grades have no class on which weekday ────
function ScheduleRulesSection() {
  const { language, showToast, currentTeacher } = useApp()
  const canEdit = currentTeacher?.role === 'admin' || currentTeacher?.is_head_teacher || currentTeacher?.english_class === 'Snapdragon'
  const { rules, setRules, loading } = useScheduleRules()
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  // Leaving the page before saving these settings asks first (lib/unsaved.ts).
  useUnsaved(dirty)
  const on = (g: number, w: number) => rules.noClass.some(r => r.grade === g && r.weekday === w)
  const toggle = (g: number, w: number) => {
    if (!canEdit) return
    setRules({ noClass: on(g, w) ? rules.noClass.filter(r => !(r.grade === g && r.weekday === w)) : [...rules.noClass, { grade: g, weekday: w }] })
    setDirty(true)
  }
  const save = async () => {
    setSaving(true)
    const err = await saveScheduleRules(rules)
    setSaving(false)
    if (err) showToast(`Error: ${err}`); else { showToast(language === 'ko' ? '시간표 규칙 저장됨' : 'Schedule rules saved'); setDirty(false); logActivity('settings', 'Schedule rules') }
  }
  return (
    <div id="set-schedule" className="mb-10 scroll-mt-[140px]">
      <div className="flex items-baseline justify-between border-b border-rule-2 pb-2 mb-3">
        <div>
          <h3 className="font-display text-[length:calc(22px*var(--ts))] leading-none text-ink">{language === 'ko' ? '수업 없는 요일' : 'Days with no class'}</h3>
          <p className="text-[length:calc(12.5px*var(--ts))] text-ink-3 mt-1">{language === 'ko' ? '체크된 요일은 수업 계획에서 회색으로 표시되고 출석에서 건너뜁니다.' : 'A checked day is grayed out in the lesson planner and skipped in attendance for that grade.'}</p>
        </div>
        {dirty && <button onClick={save} disabled={saving} className="h-8 px-3.5 rounded bg-accent text-white text-[length:calc(12.5px*var(--ts))] font-semibold hover:bg-accent-hover disabled:opacity-60">{language === 'ko' ? '저장' : 'Save'}</button>}
      </div>
      {loading ? null : (
        <table className="text-[length:calc(13px*var(--ts))] tabular-nums">
          <thead><tr><th className="text-left pr-4 py-1 eyebrow font-semibold">{language === 'ko' ? '학년' : 'Grade'}</th>{[1, 2, 3, 4, 5].map(w => <th key={w} className="px-3 py-1 eyebrow font-semibold">{WEEKDAY_LABELS[w]}</th>)}</tr></thead>
          <tbody className="divide-y divide-rule">
            {[1, 2, 3, 4, 5].map(g => (
              <tr key={g}><td className="pr-4 py-1.5 text-ink font-medium">{g}</td>
                {[1, 2, 3, 4, 5].map(w => (
                  <td key={w} className="px-3 py-1.5 text-center">
                    <button onClick={() => toggle(g, w)} disabled={!canEdit} title={on(g, w) ? (language === 'ko' ? '수업 없음' : 'No class') : (language === 'ko' ? '수업 있음' : 'Class as usual')}
                      className={`w-8 h-7 rounded border text-[length:calc(11.5px*var(--ts))] font-bold ${on(g, w) ? 'bg-ink text-paper border-ink' : 'bg-surface border-rule-2 text-ink-3 hover:border-ink-3'} disabled:cursor-default`}>{on(g, w) ? '—' : ''}</button>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!canEdit && <p className="text-[length:calc(11.5px*var(--ts))] text-ink-3 mt-2">{language === 'ko' ? '관리자 또는 스냅드래곤 교사만 변경할 수 있습니다.' : 'Admin or the Snapdragon teacher can change these.'}</p>}
    </div>
  )
}

// ─── Behavior ladder ─────────────────────────────────────────────
// How many concern or negative notes open a case, what each step asks of
// admin, and the action that closes it. Read by the database trigger that
// opens cases, so a change here applies to the next note saved.
function BehaviorLadderSection() {
  const { language, showToast, currentTeacher } = useApp()
  const ko = language === 'ko'
  const isAdmin = currentTeacher?.role === 'admin' || currentTeacher?.is_head_teacher
  const [s, setS] = useState<LadderSettings>(DEFAULT_LADDER)
  const [loaded, setLoaded] = useState(false)
  const [saving, setSaving] = useState(false)
  useEffect(() => { loadLadderSettings().then(v => { setS(v); setLoaded(true) }) }, [])
  const setStep = (i: number, patch: Partial<LadderSettings['steps'][number]>) => setS(prev => ({ ...prev, steps: prev.steps.map((st, k) => k === i ? { ...st, ...patch } : st) }))
  const save = async () => {
    const steps = s.steps.filter(st => Number(st.threshold) > 0)
    if (!steps.length) { showToast(ko ? '단계가 하나 이상 필요합니다' : 'Keep at least one step'); return }
    setSaving(true)
    const err = await saveLadderSettings({ steps: steps.map(st => ({ threshold: Math.max(1, Math.round(Number(st.threshold))), label: st.label.trim(), action: st.action.trim() || 'Done' })), overdue_days: Math.max(0, Math.round(Number(s.overdue_days))) })
    setSaving(false)
    if (err) showToast(`Error: ${err}`); else { showToast(ko ? '행동 단계 저장됨' : 'Behavior ladder saved'); logActivity('settings', 'Behavior ladder') }
  }
  const field = 'h-8 px-2.5 bg-surface border border-rule-2 rounded text-[length:calc(12.5px*var(--ts))] text-ink disabled:opacity-60'
  return (
    <section id="set-ladder" className="mb-12 scroll-mt-[140px]">
      <div className="flex items-end justify-between gap-4 mb-3 flex-wrap">
        <div>
          <h2 className="font-display text-[length:calc(22px*var(--ts))] leading-none text-ink">{ko ? '행동 단계' : 'Behavior ladder'}</h2>
          <p className="text-[length:calc(12.5px*var(--ts))] text-ink-2 mt-1.5 max-w-2xl">{ko
            ? '우려·부정 기록이 기준 수에 이르면 사례가 열리고, 관리자와 담임에게 긴급 공지가 갑니다. 조치를 기록하면 사례가 닫히고 학생 기록에 학부모 연락으로 남으며, 그때부터 다시 셉니다. 교사가 직접 표시한 기록은 즉시 사례를 엽니다.'
            : 'When a student reaches the number of concern or negative notes on a step, a case opens: the notes bundled together on the admin dashboard, with no dismiss, and an urgent notice to every admin and the class teacher. Recording the step’s action closes the case, writes a parent-contact entry on the student’s log, and restarts the count. A note a teacher flags by hand opens a case at once.'}</p>
        </div>
        {isAdmin && <button onClick={save} disabled={saving || !loaded} className="h-9 px-4 rounded bg-accent text-white text-[length:calc(13px*var(--ts))] font-semibold hover:bg-accent-hover disabled:opacity-50 inline-flex items-center gap-1.5">{saving && <Loader2 size={13} className="animate-spin" />}{ko ? '저장' : 'Save'}</button>}
      </div>
      <div className="border border-rule-2 rounded-lg overflow-hidden">
        <table className="w-full text-[length:calc(12.5px*var(--ts))]">
          <thead><tr className="bg-paper-2 text-[length:calc(12px*var(--ts))] text-ink-2">
            <th className="text-left px-4 py-2 w-16">{ko ? '단계' : 'Step'}</th><th className="text-left px-3 py-2 w-28">{ko ? '기록 수' : 'Notes to open'}</th><th className="text-left px-3 py-2">{ko ? '관리자가 하는 일' : 'What admin does'}</th><th className="text-left px-3 py-2 w-56">{ko ? '종료 조치 (버튼 이름)' : 'Action that closes it (button)'}</th><th className="w-10" />
          </tr></thead>
          <tbody className="divide-y divide-rule">
            {s.steps.map((st, i) => (
              <tr key={i}>
                <td className="px-4 py-2 font-semibold text-ink">{i + 1}</td>
                <td className="px-3 py-2"><input type="number" min={1} value={st.threshold} disabled={!isAdmin} onChange={e => setStep(i, { threshold: Number(e.target.value) })} className={`${field} w-20 text-center tabular-nums`} /></td>
                <td className="px-3 py-2"><input value={st.label} disabled={!isAdmin} onChange={e => setStep(i, { label: e.target.value })} placeholder={ko ? '예: 관리자 검토 및 학부모 연락' : 'e.g. Admin review and parent contact'} className={`${field} w-full`} /></td>
                <td className="px-3 py-2"><input value={st.action} disabled={!isAdmin} onChange={e => setStep(i, { action: e.target.value })} placeholder={ko ? '예: 학부모 연락 완료' : 'e.g. Parents contacted'} className={`${field} w-full`} /></td>
                <td className="px-2 py-2 text-right">{isAdmin && s.steps.length > 1 && <button onClick={() => setS(prev => ({ ...prev, steps: prev.steps.filter((_, k) => k !== i) }))} className="text-ink-3 hover:text-bad" title={ko ? '단계 삭제' : 'Remove step'}><X size={13} /></button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="px-4 py-2.5 bg-paper-2/60 border-t border-rule-2 flex items-center gap-4 flex-wrap text-[length:calc(12.5px*var(--ts))] text-ink-2">
          {isAdmin && <button onClick={() => setS(prev => ({ ...prev, steps: [...prev.steps, { threshold: 3, label: '', action: '' }] }))} className="text-accent hover:underline">+ {ko ? '단계 추가' : 'Add a step'}</button>}
          <label className="inline-flex items-center gap-2 ml-auto">{ko ? '다음 수업일까지 확인하지 않으면 빨간 띠:' : 'Red bar on every admin page after'}<input type="number" min={0} value={s.overdue_days} disabled={!isAdmin} onChange={e => setS(prev => ({ ...prev, overdue_days: Number(e.target.value) }))} className={`${field} w-16 text-center tabular-nums`} />{ko ? '수업일' : 'school days unread'}</label>
        </div>
      </div>
      <p className="text-[length:calc(11.5px*var(--ts))] text-ink-3 mt-2">{ko ? '다음 단계는 이전 사례가 종료된 뒤 그 시점부터 센 기록 수로 열립니다. 마지막 단계는 반복됩니다.' : 'The next step starts counting from the moment the previous case was closed. The last step repeats.'}</p>
    </section>
  )
}
