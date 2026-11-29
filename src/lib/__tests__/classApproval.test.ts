import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/activity', () => ({ logActivity: () => {} }))

import { approvalState, approveClasses, cappedLines, classSnapshot, classesToApprove, snapshotDiff, splitToApprove, type ClassApproval, type SnapshotItem } from '@/lib/classApproval'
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

const appr = (cls: string, snapshot: SnapshotItem[], year = '2026'): ClassApproval =>
  ({ id: cls, english_class: cls, academic_year: year, snapshot, approved_by: 't', approved_by_name: 'Kyla', approved_at: '2026-11-29T00:00:00Z' })

describe('approvalState', () => {
  it('is none, approved or changed', () => {
    const now = [it_({})]
    expect(approvalState(undefined, now)).toBe('none')
    expect(approvalState(appr('Daisy', [it_({})]), now)).toBe('approved')
    expect(approvalState(appr('Daisy', [it_({ term: 'fall' })]), now)).toBe('changed')
    expect(approvalState(appr('Daisy', []), now)).toBe('changed')
  })
})

describe('classesToApprove', () => {
  const snaps: Record<string, SnapshotItem[]> = { Lily: [it_({})], Camellia: [it_({})], Daisy: [it_({ book_id: 'b2' })], Sunflower: [] }
  it('takes classes with books that are not approved or changed since, in class order', () => {
    const approvals = [appr('Camellia', [it_({})]), appr('Daisy', [it_({})])]
    expect(classesToApprove(['Lily', 'Camellia', 'Daisy', 'Sunflower'], '2026', approvals, c => snaps[c] ?? [])).toEqual(['Lily', 'Daisy'])
  })
  it('ignores an approval from another year', () => {
    expect(classesToApprove(['Camellia'], '2026', [appr('Camellia', [it_({})], '2025')], c => snaps[c])).toEqual(['Camellia'])
  })
})

describe('splitToApprove', () => {
  const snaps: Record<string, SnapshotItem[]> = { Lily: [it_({})], Camellia: [it_({})], Daisy: [it_({ book_id: 'b2' })], Rose: [it_({})], Sunflower: [] }
  it('splits not approved from changed since approved, each in class order', () => {
    const approvals = [appr('Camellia', [it_({})]), appr('Daisy', [it_({})])]
    expect(splitToApprove(['Lily', 'Camellia', 'Daisy', 'Rose', 'Sunflower'], '2026', approvals, c => snaps[c] ?? []))
      .toEqual({ none: ['Lily', 'Rose'], changed: ['Daisy'], all: ['Lily', 'Daisy', 'Rose'] })
  })
})

describe('cappedLines', () => {
  it('bullets up to the cap, then +N more', () => {
    expect(cappedLines(['a', 'b'], false)).toEqual(['• a', '• b'])
    expect(cappedLines(['a', 'b', 'c', 'd', 'e'], false)).toEqual(['• a', '• b', '• c', '• +2 more'])
    expect(cappedLines(['a', 'b', 'c', 'd'], true, 2)).toEqual(['• a', '• b', '• 외 2건'])
  })
})

describe('approveClasses', () => {
  it('approves each with its own snapshot and reports failures without stopping', async () => {
    const calls: string[] = []
    const r = await approveClasses(['Lily', 'Daisy', 'Marigold'], '2026', c => [it_({ name: c })], { id: 't', name: 'Kyla' },
      async (cls, _y, snap) => { calls.push(`${cls}:${snap[0].name}`); return cls === 'Daisy' ? 'network down' : null })
    expect(calls).toEqual(['Lily:Lily', 'Daisy:Daisy', 'Marigold:Marigold'])
    expect(r.approved).toEqual(['Lily', 'Marigold'])
    expect(r.failed).toEqual([{ cls: 'Daisy', error: 'network down' }])
  })
})
