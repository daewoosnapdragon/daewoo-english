import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/activity', () => ({ logActivity: () => {} }))

import { classSnapshot, snapshotDiff, type SnapshotItem } from '@/lib/classApproval'
import type { CurriculumPlacement } from '@/lib/curriculumPacing'

const pl = (o: Partial<CurriculumPlacement> & { id: string }): CurriculumPlacement => ({
  book_id: 'b1', english_class: 'Daisy', grade: 1, academic_year: '2026', term: 'spring', is_master: true,
  created_by: null, created_at: '', updated_at: '', ...o,
})
const it_ = (o: Partial<SnapshotItem>): SnapshotItem => ({ grade: 1, book_id: 'b1', term: 'spring', modules: [], name: 'Book', ...o })

describe('classSnapshot', () => {
  it('takes only that class, year and master placements, sorted by grade, name, term', () => {
    const names: Record<string, string> = { a: 'Zed', b: 'Alpha', c: 'Other' }
    const ps = [
      pl({ id: '1', book_id: 'a', grade: 2 }),
      pl({ id: '2', book_id: 'b', grade: 2, term: 'year' }),
      pl({ id: '3', book_id: 'b', grade: 2, term: 'fall' }),
      pl({ id: '4', book_id: 'a', grade: 1 }),
      pl({ id: '5', book_id: 'c', english_class: 'Lily' }),
      pl({ id: '6', book_id: 'c', academic_year: '2025' }),
      pl({ id: '7', book_id: 'c', is_master: false }),
    ]
    const s = classSnapshot('Daisy', '2026', ps, p => (p.id === '4' ? ['M2', 'M1'] : []), id => names[id])
    expect(s.map(x => `${x.grade}${x.name}${x.term}`)).toEqual(['1Zedspring', '2Alphafall', '2Alphayear', '2Zedspring'])
    expect(s[0].modules).toEqual(['M2', 'M1'])
  })
})

describe('snapshotDiff', () => {
  it('is empty when equal, names aside', () => {
    expect(snapshotDiff([it_({ name: 'Old' })], [it_({ name: 'New' })], false)).toEqual([])
  })
  it('added and removed', () => {
    expect(snapshotDiff([], [it_({ grade: 3, book_id: 'x', name: 'Rich Reading Basic 3' })], false)).toEqual(['G3: + Rich Reading Basic 3 (spring)'])
    expect(snapshotDiff([it_({ grade: 3, book_id: 'y', name: 'Rich Reading Basic 2' })], [], false)).toEqual(['G3: − Rich Reading Basic 2 (spring)'])
  })
  it('term change', () => {
    expect(snapshotDiff([it_({ grade: 2, name: 'Hand in Hand 2' })], [it_({ grade: 2, name: 'Hand in Hand 2', term: 'year' })], false))
      .toEqual(['G2: Hand in Hand 2 spring → year'])
  })
  it('one copy of a book in spring and fall moved: one term line', () => {
    const saved = [it_({ name: 'HH', term: 'spring' }), it_({ name: 'HH', term: 'fall' })]
    const now = [it_({ name: 'HH', term: 'spring' }), it_({ name: 'HH', term: 'year' })]
    expect(snapshotDiff(saved, now, false)).toEqual(['G1: HH fall → year'])
  })
  it('modules change', () => {
    const a = it_({ name: 'Into Reading 1', modules: ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8'] })
    const b = it_({ name: 'Into Reading 1', modules: ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8', 'M9', 'M10'] })
    expect(snapshotDiff([a], [b], false)).toEqual(['G1: Into Reading 1 modules M1–M8 → M1–M10'])
    expect(snapshotDiff([it_({ name: 'IR' })], [it_({ name: 'IR', modules: ['M1', 'M2', 'M3', 'M4', 'M5'] })], false)).toEqual(['G1: IR modules (none) → M1–M5'])
  })
  it('sorted by grade; Korean non-empty', () => {
    const now = [it_({ grade: 3, book_id: 'x', name: 'A' }), it_({ grade: 1, book_id: 'y', name: 'B' })]
    expect(snapshotDiff([], now, false).map(l => l.slice(0, 2))).toEqual(['G1', 'G3'])
    const ko = snapshotDiff([it_({ name: 'HH' })], [it_({ name: 'HH', term: 'year', modules: ['M1'] }), it_({ grade: 2, book_id: 'z' })], true)
    expect(ko.length).toBe(3)
    ko.forEach(l => expect(l.length).toBeGreaterThan(0))
    const none = snapshotDiff([it_({ name: 'IR' })], [it_({ name: 'IR', modules: ['M1', 'M2'] })], true)
    expect(none[0]).toContain('없음')
    expect(none[0]).not.toContain('(none)')
  })
})
