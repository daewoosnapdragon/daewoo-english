'use client'

import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { supabase } from '@/lib/supabase'
import { Student, Teacher, SchoolSettings, EnglishClass, Grade, ENGLISH_CLASSES, PLACED_ENGLISH_CLASSES } from '@/types'

// ─── Remembered reads ────────────────────────────────────────────────
// Lists most pages need (the teachers, a class's students) are kept in
// memory for the session. A page opened again shows what it had at once and
// refreshes quietly behind it, so moving between pages does not start from
// nothing every time.

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

// ─── Teachers ────────────────────────────────────────────────────────

let teachersCache: Teacher[] | null = null

export function useTeachers() {
  const [teachers, setTeachers] = useState<Teacher[]>(teachersCache || [])
  const [loading, setLoading] = useState(!teachersCache)

  useEffect(() => {
    let cancelled = false
    async function fetch() {
      const { data, error } = await supabase
        .from('teachers')
        .select('*')
        .eq('is_active', true)
        .order('role', { ascending: false }) // admin first
      if (cancelled) return
      if (!error && data) {
        if (!same(data, teachersCache)) { teachersCache = data; setTeachers(data) }
      }
      setLoading(false)
    }
    fetch()
    return () => { cancelled = true }
  }, [])

  return { teachers, loading }
}

// ─── Students ────────────────────────────────────────────────────────

interface UseStudentsOptions {
  grade?: Grade | null
  english_class?: EnglishClass | null
  teacher_id?: string | null
  search?: string
}

const studentsCache = new Map<string, Student[]>()

function filterStudents(list: Student[], search?: string) {
  if (!search) return list
  const q = search.toLowerCase()
  return list.filter(s =>
    s.english_name.toLowerCase().includes(q) ||
    s.korean_name.includes(q) ||
    String(s.class_number).includes(q)
  )
}

export function useStudents(options: UseStudentsOptions = {}) {
  const key = JSON.stringify([options.grade || null, options.english_class || null, options.teacher_id || null])
  const [all, setAll] = useState<Student[]>(studentsCache.get(key) || [])
  const [loading, setLoading] = useState(!studentsCache.has(key))
  const [error, setError] = useState<string | null>(null)
  // Changing grade/class starts a new fetch while the previous one is still in
  // flight. Without this counter the slower (older) response can land last and
  // leave another class's roster on screen.
  const requestId = useRef(0)

  const fetchStudents = useCallback(async () => {
    const req = ++requestId.current
    const cached = studentsCache.get(key)
    // What this class had last time shows at once; only a first visit waits.
    if (cached) { setAll(cached); setLoading(false) } else { setLoading(true) }
    setError(null)

    let query = supabase
      .from('students')
      .select(`
        *,
        teachers ( name )
      `)
      .eq('is_active', true)

    if (options.grade) query = query.eq('grade', options.grade)
    if (options.english_class) query = query.eq('english_class', options.english_class)
    if (options.teacher_id) query = query.eq('teacher_id', options.teacher_id)

    query = query.order('grade').order('english_class').order('korean_name')

    const { data, error: err } = await query
    if (req !== requestId.current) return

    if (err) {
      setError(err.message)
      setLoading(false)
      return
    }

    const result = (data || []).map((row: any) => ({
      ...row,
      teacher_name: row.teachers?.name || '',
    }))
    if (!same(result, studentsCache.get(key))) { studentsCache.set(key, result); setAll(result) }
    setLoading(false)
  }, [key])

  useEffect(() => {
    fetchStudents()
  }, [fetchStudents])

  // Search filters what is loaded; it does not ask the database again.
  const students = useMemo(() => filterStudents(all, options.search), [all, options.search])

  return { students, loading, error, refetch: fetchStudents }
}

// ─── Student Count by Class ──────────────────────────────────────────

export interface ClassCount {
  english_class: EnglishClass
  grade: Grade
  count: number
}

export function useClassCounts() {
  const [counts, setCounts] = useState<ClassCount[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function fetch() {
      const { data, error } = await supabase
        .from('students')
        .select('grade, english_class')
        .eq('is_active', true)

      if (!error && data) {
        const map = new Map<string, ClassCount>()
        data.forEach((row: any) => {
          const key = `${row.grade}-${row.english_class}`
          if (!map.has(key)) {
            map.set(key, { english_class: row.english_class, grade: row.grade, count: 0 })
          }
          map.get(key)!.count++
        })
        setCounts(Array.from(map.values()))
      }
      setLoading(false)
    }
    fetch()
  }, [])

  return { counts, loading }
}

// ─── Available Classes (filters out Unplaced when no unplaced students) ──

export function useAvailableClasses() {
  const [hasUnplaced, setHasUnplaced] = useState(false)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function check() {
      const { count, error } = await supabase
        .from('students')
        .select('id', { count: 'exact', head: true })
        .eq('is_active', true)
        .eq('english_class', 'Unplaced')
      if (!error) setHasUnplaced((count || 0) > 0)
      setLoading(false)
    }
    check()
  }, [])

  return { classes: hasUnplaced ? ENGLISH_CLASSES : PLACED_ENGLISH_CLASSES, hasUnplaced, loading }
}

// ─── School Settings ─────────────────────────────────────────────────

export function useSchoolSettings() {
  const [settings, setSettings] = useState<SchoolSettings | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function fetch() {
      const { data, error } = await supabase
        .from('school_settings')
        .select('*')
        .limit(1)
        .single()
      if (!error && data) setSettings(data)
      setLoading(false)
    }
    fetch()
  }, [])

  const updateSettings = async (updates: Partial<SchoolSettings>) => {
    if (!settings) return
    const { error } = await supabase
      .from('school_settings')
      .update(updates)
      .eq('id', settings.id)
    if (!error) setSettings({ ...settings, ...updates })
    return error
  }

  return { settings, loading, updateSettings }
}

// ─── Semesters ───────────────────────────────────────────────────────
// Semesters live in AppContext (see lib/context.tsx) so that every view shares
// one active semester and non-admin accounts can be pinned to it.

// ─── Student CRUD ────────────────────────────────────────────────────

export function useStudentActions() {
  const addStudent = async (student: Omit<Student, 'id' | 'created_at' | 'updated_at'>) => {
    const { data, error } = await supabase
      .from('students')
      .insert(student)
      .select()
      .single()
    return { data, error }
  }

  const updateStudent = async (id: string, updates: Partial<Student>) => {
    const { data, error } = await supabase
      .from('students')
      .update(updates)
      .eq('id', id)
      .select()
      .single()
    return { data, error }
  }

  const deactivateStudent = async (id: string) => {
    const { error } = await supabase
      .from('students')
      .update({ is_active: false })
      .eq('id', id)
    return { error }
  }

  return { addStudent, updateStudent, deactivateStudent }
}
