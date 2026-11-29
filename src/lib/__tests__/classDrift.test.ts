import { describe, it, expect } from 'vitest'
import { anchoredWeeks, drawLine, findAnchors, schoolWeekLabels, stretchModule, weekLabels, type ClassTap } from '../classDrift'
import type { CurriculumPacing, CurriculumPlacement } from '../curriculumPacing'

const pl = (id: string, grade: number): CurriculumPlacement => ({ id, book_id: 'b', english_class: 'Daisy', grade, academic_year: '2026', term: 'year', is_master: true, created_by: null, created_at: '', updated_at: '' })
const row = (placement_id: string, unit_id: string, sort_order: number): CurriculumPacing => ({ id: placement_id + unit_id, placement_id, unit_id, sort_order, weeks: 2, owner: 'master', created_at: '', updated_at: '' })
const placements = [pl('p3', 3), pl('p4', 4)]
const pacing = [row('p3', 'u1', 1), row('p3', 'u2', 2), row('p3', 'u3', 3), row('p4', 'x1', 1), row('p4', 'x2', 2)]
const day = (date: string, unit_id: string, placement_id: string | null = null) => ({ date, unit_id, lesson_id: null, placement_id })
const base = { placements, pacing, taps: [] as ClassTap[], today: '2026-12-01' }
const tap = (unit_id: string, week_monday: string): ClassTap => ({ placement_id: 'p3', unit_id, week_monday, set_by_name: 'Kyla', set_at: '2026-11-29' })

describe('findAnchors', () => {
  it('takes the furthest unit in plan order', () => {
    const a = findAnchors({ ...base, linked: [{ grade: 3, days: [day('2026-01-12', 'u3'), day('2026-01-19', 'u1')] }] }).get('p3')
    expect(a).toMatchObject({ unitId: 'u3', monday: '2026-01-12', source: 'plans' })
  })
  it('uses the earliest date of that unit', () => {
    const a = findAnchors({ ...base, linked: [{ grade: 3, days: [day('2026-01-21', 'u3'), day('2026-01-14', 'u3')] }] }).get('p3')
    expect(a?.monday).toBe('2026-01-12')
  })
  it('ignores units not on the plan and rows too far ahead', () => {
    const a = findAnchors({ ...base, linked: [{ grade: 3, days: [day('2026-11-20', 'zz'), day('2027-01-13', 'u3'), day('2027-02-01', 'u2'), day('2026-11-20', 'u1')] }] }).get('p3')
    expect(a).toMatchObject({ unitId: 'u1' })
  })
  it('matches by placement_id when it is one of the placements, else by unit within the grade', () => {
    const m = findAnchors({ ...base, linked: [{ grade: 3, days: [day('2026-11-10', 'u3', 'p4'), day('2026-11-10', 'u2', 'other')] }] })
    expect(m.get('p3')?.unitId).toBe('u2')
    expect(m.has('p4')).toBe(false)
    const n = findAnchors({ ...base, linked: [{ grade: 4, days: [day('2026-11-10', 'u3')] }] })
    expect(n.size).toBe(0)
  })
  it('uses a tap when nothing in the plans is after its week', () => {
    const t = tap('u2', '2026-11-09')
    const a = findAnchors({ ...base, taps: [t], linked: [] }).get('p3')
    expect(a).toMatchObject({ unitId: 'u2', monday: '2026-11-09', source: 'tap', setByName: 'Kyla', setAt: '2026-11-29' })
    const b = findAnchors({ ...base, taps: [t], linked: [{ grade: 3, days: [day('2026-11-15', 'u3')] }] }).get('p3')
    expect(b?.source).toBe('tap')
    const c = findAnchors({ ...base, taps: [t], linked: [{ grade: 3, days: [day('2026-11-16', 'u3')] }] }).get('p3')
    expect(c).toMatchObject({ source: 'plans', unitId: 'u3' })
  })
  it('a review of an earlier unit after the tap never pulls the plan back', () => {
    const t = tap('u3', '2026-11-09')
    // The week after the tap links u1 (a review): the tap on u3 holds.
    const a = findAnchors({ ...base, taps: [t], linked: [{ grade: 3, days: [day('2026-11-17', 'u1')] }] }).get('p3')
    expect(a).toMatchObject({ source: 'tap', unitId: 'u3', monday: '2026-11-09' })
    // The same unit as the tap, or a later one, after its week: the plans win.
    const b = findAnchors({ ...base, taps: [tap('u2', '2026-11-09')], linked: [{ grade: 3, days: [day('2026-11-17', 'u1'), day('2026-11-18', 'u2')] }] }).get('p3')
    expect(b).toMatchObject({ source: 'plans', unitId: 'u2', monday: '2026-11-16' })
  })
  it('ignores a tap whose unit is not on the plan; empty when nothing', () => {
    expect(findAnchors({ ...base, taps: [tap('zz', '2026-11-09')], linked: [] }).size).toBe(0)
    expect(findAnchors({ ...base, linked: [] }).size).toBe(0)
  })
})

describe('anchoredWeeks', () => {
  const w = [2, 2, 2, 2], r = [0, 0, 0, 0]
  const at = (x: { start: number; weeks: number[]; reviews: number[] }, a: number) =>
    x.start + x.weeks.slice(0, a).reduce((p, c) => p + c, 0) + x.reviews.slice(0, a).reduce((p, c) => p + c, 0)
  it('stretches the unit before when behind', () => expect(anchoredWeeks(0, w, r, 2, 6)).toEqual({ start: 0, weeks: [2, 4, 2, 2], reviews: r }))
  it('shrinks and cuts when ahead', () => {
    expect(anchoredWeeks(0, w, r, 2, 3).weeks).toEqual([2, 1, 2, 2])
    expect(anchoredWeeks(0, w, r, 2, 1).weeks).toEqual([1, 0, 2, 2])
  })
  it('starts the book at the anchor when first or earlier than the start', () => {
    expect(anchoredWeeks(0, w, r, 0, 5)).toEqual({ start: 5, weeks: w, reviews: r })
    expect(anchoredWeeks(4, w, r, 1, 2)).toEqual({ start: 2, weeks: [0, 2, 2, 2], reviews: r })
  })
  it('keeps review weeks', () => expect(anchoredWeeks(0, w, [1, 0, 0, 0], 1, 5)).toMatchObject({ weeks: [4, 2, 2, 2], reviews: [1, 0, 0, 0] }))
  it('cuts reviews before the anchor too, so the anchor starts at its week', () => {
    const a = anchoredWeeks(4, w, [1, 0, 0, 0], 1, 2)
    expect(a).toEqual({ start: 2, weeks: [0, 2, 2, 2], reviews: [0, 0, 0, 0] })
    expect(at(a, 1)).toBe(2)
    const b = anchoredWeeks(0, w, [1, 1, 0, 0], 2, 1)
    expect(at(b, 2)).toBe(1)
    expect(b.reviews).toEqual([0, 0, 0, 0])
  })
  it('stretches the unit before a review on it when behind, keeping the review', () => {
    const a = anchoredWeeks(0, [2, 2, 2], [0, 1, 0], 2, 7)
    expect(a).toEqual({ start: 0, weeks: [2, 4, 2], reviews: [0, 1, 0] })
    expect(at(a, 2)).toBe(7)
  })
  it('when ahead, the unit before the anchor takes the space first and its review is cut', () => {
    // Planned start of unit 3 is 5; the class is there at 3: unit 2 gets the 1 week left, no blank review gap.
    const a = anchoredWeeks(0, [2, 2, 2], [0, 1, 0], 2, 3)
    expect(a).toEqual({ start: 0, weeks: [2, 1, 2], reviews: [0, 0, 0] })
    expect(at(a, 2)).toBe(3)
    const b = anchoredWeeks(0, [2, 2, 2], [0, 1, 0], 2, 4.5)
    expect(b).toEqual({ start: 0, weeks: [2, 2, 2], reviews: [0, 0.5, 0] })
    expect(at(b, 2)).toBe(4.5)
  })
})

describe('weekLabels', () => {
  it('numbers teaching columns per half', () => {
    expect(weekLabels([
      { half: 'spring', teaching: true }, { half: 'spring', teaching: false }, { half: 'spring', teaching: true },
      { half: 'fall', teaching: true }, { half: 'fall', teaching: false }, { half: 'fall', teaching: true },
    ])).toEqual([1, null, 2, 1, null, 2])
  })
})

describe('schoolWeekLabels', () => {
  const halves = ['spring', 'spring', 'spring', 'spring', 'fall', 'fall', 'fall'] as const
  it('leaves a week unnumbered only when every grade is off; a grade-only week keeps its number', () => {
    // Column 2: off for every grade (a school holiday). Column 3: grade 2 only (a trip). Column 5: before the fall books start, for all.
    const off = [new Set([2, 5]), new Set([2, 3, 5]), new Set([2, 5])]
    expect(schoolWeekLabels([...halves], off)).toEqual([1, null, 2, 3, null, 1, 2])
  })
  it('numbers every week when no grade is off, or with no grades', () => {
    expect(schoolWeekLabels([...halves], [new Set(), new Set()])).toEqual([1, 2, 3, 4, 1, 2, 3])
    expect(schoolWeekLabels([...halves], [])).toEqual([1, 2, 3, 4, 1, 2, 3])
  })
})

describe('stretchModule', () => {
  it('shares the new module total in halves', () => expect(stretchModule([1, 1, 1, 2], 0, 2, 1)).toEqual([1, 1.5, 1.5, 2]))
  it('clamps to one week', () => expect(stretchModule([1, 1, 1, 2], 0, 2, -9)).toEqual([0.5, 0.5, 0.5, 2]))
  it('a lone half-week story stays half a week with no move or a shrink', () => {
    expect(stretchModule([0.5, 2], 0, 0, 0)).toEqual([0.5, 2])
    expect(stretchModule([0.5, 2], 0, 0, -1)).toEqual([0.5, 2])
    expect(stretchModule([0.5, 2], 0, 0, -3)).toEqual([0.5, 2])
  })
  it('no move leaves uneven stories as they are', () => expect(stretchModule([1, 0.5, 1.5], 0, 2, 0)).toEqual([1, 0.5, 1.5]))
  it('a shrink never makes the module longer', () => {
    for (const d of [-1, -2, -5]) { const w = stretchModule([0.5, 0.5, 0.5, 2], 0, 2, d); expect(w[0] + w[1] + w[2]).toBeLessThanOrEqual(1.5) }
  })
})

describe('drawLine', () => {
  const bk = (id: string, base: number, weeks: number[], extra: Partial<{ created_at: string; reviews: number[]; anchor: { index: number; start: number } }> = {}) => ({ id, base, created_at: extra.created_at || id, weeks, reviews: extra.reviews || [], anchor: extra.anchor })
  it('follows on as before when nothing is anchored', () => {
    const m = drawLine([bk('b', 0, [1, 1]), bk('a', 0, [2, 2], { reviews: [0, 1] })])
    expect(m.get('a')).toEqual({ start: 0, weeks: [2, 2], reviews: [0, 1] })
    expect(m.get('b')?.start).toBe(5)
  })
  it('a book starts at its term when the one before ends earlier', () => {
    const m = drawLine([bk('a', 0, [2]), bk('b', 10, [1])])
    expect(m.get('b')?.start).toBe(10)
  })
  it('a re-anchored book that is behind pushes the next book later', () => {
    // a: units 2,2,2 from 0; the class reached unit 3 only at week 6 (planned 4): unit 2 stretches, a ends at 8.
    const m = drawLine([bk('a', 0, [2, 2, 2], { anchor: { index: 2, start: 6 } }), bk('b', 0, [3])])
    expect(m.get('a')).toEqual({ start: 0, weeks: [2, 4, 2], reviews: [0, 0, 0] })
    expect(m.get('b')?.start).toBe(8)
  })
  it('a re-anchored book that is ahead pulls the next book earlier', () => {
    const m = drawLine([bk('a', 0, [2, 2, 2], { anchor: { index: 2, start: 3 } }), bk('b', 0, [3])])
    expect(m.get('a')?.weeks).toEqual([2, 1, 2])
    expect(m.get('b')?.start).toBe(5)
  })
  it('an anchor before a following book’s start moves its start there', () => {
    const m = drawLine([bk('a', 0, [4]), bk('b', 0, [2, 2], { anchor: { index: 1, start: 2 } })])
    expect(m.get('b')).toEqual({ start: 2, weeks: [0, 2], reviews: [0, 0] })
    // The class has moved on from a: it is cut where b starts.
    expect(m.get('a')).toEqual({ start: 0, weeks: [2], reviews: [0], cut: true })
  })
  it('cuts the book before in order, unit then its review, and the book after follows the anchored one', () => {
    const m = drawLine([bk('a', 0, [2, 2], { reviews: [1, 0] }), bk('b', 0, [2, 2], { anchor: { index: 0, start: 2.5 } }), bk('c', 0, [1])])
    expect(m.get('a')).toEqual({ start: 0, weeks: [2, 0], reviews: [0.5, 0], cut: true })
    expect(m.get('b')?.start).toBe(2.5)
    expect(m.get('c')?.start).toBe(6.5)
  })
  it('a book that would start after the anchor draws nothing', () => {
    const m = drawLine([bk('a', 0, [3]), bk('x', 0, [2], { created_at: 'a2' }), bk('b', 0, [2], { anchor: { index: 0, start: 1 } })])
    expect(m.get('a')).toEqual({ start: 0, weeks: [1], reviews: [0], cut: true })
    expect(m.get('x')).toEqual({ start: 3, weeks: [0], reviews: [0], cut: true })
    expect(m.get('b')?.start).toBe(1)
  })
  it('leaves a book that ends before the anchor alone', () => {
    const m = drawLine([bk('a', 0, [2]), bk('x', 0, [3], { created_at: 'a2' }), bk('b', 0, [2], { anchor: { index: 0, start: 3 } })])
    expect(m.get('a')).toEqual({ start: 0, weeks: [2], reviews: [0] })
    expect(m.get('x')).toEqual({ start: 2, weeks: [1], reviews: [0], cut: true })
  })
})
