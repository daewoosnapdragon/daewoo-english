import { describe, it, expect } from 'vitest'
import { aimWeek, curriculumStart, fitToTerm, masterRows, sectionEnds, totalWeeks, yearFor, barsForView, boardLanes, halfOf, holidayWeeks, layoutPacing, mondayOf, termDates, todayPosition, weekList, yearWeeks, type CurriculumPacing, type CurriculumPlacement } from '../curriculumPacing'
import type { CurriculumBook, CurriculumSeries, CurriculumUnit } from '../curriculumCore'

const sems = [
  { academic_year: '2027-2028', type: 'fall_mid', start_date: '2027-08-30', end_date: '2027-10-22' },
  { academic_year: '2027-2028', type: 'fall_final', start_date: '2027-10-25', end_date: '2027-12-31' },
  { academic_year: '2027-2028', type: 'spring_mid', start_date: '2028-03-02', end_date: '2028-04-28' },
  { academic_year: '2027-2028', type: 'spring_final', start_date: '2028-05-01', end_date: '2028-07-14' },
]

describe('weeks', () => {
  it('finds the Monday of a week', () => {
    expect(mondayOf('2027-09-01')).toBe('2027-08-30')  // a Wednesday
    expect(mondayOf('2027-09-05')).toBe('2027-08-30')  // the Sunday after
    expect(mondayOf('2027-08-30')).toBe('2027-08-30')
  })
  it('lists the weeks of a span, numbered from 1', () => {
    const w = weekList('2027-08-30', '2027-09-17')
    expect(w.map(x => x.n)).toEqual([1, 2, 3])
    expect(w[2].monday).toBe('2027-09-13'); expect(w[2].friday).toBe('2027-09-17')
    expect(weekList('2027-09-17', '2027-08-30')).toEqual([])
  })
  it('takes a term from the earliest start and latest end of its grading periods', () => {
    expect(termDates(sems, '2027-2028', 'fall')).toEqual({ start: '2027-08-30', end: '2027-12-31' })
    expect(termDates(sems, '2027-2028', 'spring')).toEqual({ start: '2028-03-02', end: '2028-07-14' })
    expect(termDates(sems, '2026-2027', 'fall')).toEqual({ start: null, end: null })
  })
  it('knows which half a date is in', () => {
    expect(halfOf(sems, '2027-2028', '2027-11-03')).toBe('fall')
    expect(halfOf(sems, '2027-2028', '2028-03-10')).toBe('spring')
    expect(halfOf(sems, '2027-2028', '2028-01-20')).toBe('fall')   // the winter break, after the fall, still shows the fall
  })
})

const unit = (id: string, weeks = 2): CurriculumUnit => ({ id, book_id: 'b1', sort_order: 0, title: id, summary: '', skill_tags: [], ccss_codes: [], default_weeks: weeks, source: 'claude', confirmed_by: null, confirmed_at: null, drive_folder_url: '', created_at: '', updated_at: '' })
const pace = (id: string, unit_id: string, sort_order: number, weeks: number, placement_id = 'p1'): CurriculumPacing => ({ id, placement_id, unit_id, sort_order, weeks, owner: 'master', created_at: '', updated_at: '' })

describe('layout', () => {
  const units = [unit('u1'), unit('u2'), unit('u3')]
  const pacing = [pace('a', 'u2', 2, 3), pace('b', 'u1', 1, 2), pace('c', 'u3', 3, 1.5)]
  it('adds the weeks up in sort order', () => {
    const bars = layoutPacing(pacing, units)
    expect(bars.map(b => [b.unit.id, b.start, b.end])).toEqual([['u1', 1, 2], ['u2', 3, 5], ['u3', 6, 6.5]])
  })
  it('skips pacing rows whose unit is gone', () => {
    expect(layoutPacing([pace('x', 'nope', 1, 2)], units)).toEqual([])
  })
  it('shows a year placement in the fall shifted back by the spring weeks, cut at the edges', () => {
    const yw = { spring: weekList('2027-03-01', '2027-03-26'), fall: weekList('2027-08-30', '2027-09-17') }  // 4 spring weeks, 3 fall weeks
    const bars = layoutPacing([pace('a', 'u1', 1, 3), pace('b', 'u2', 2, 3), pace('c', 'u3', 3, 3)], units)
    const fall = barsForView(bars, 'year', 'fall', yw)
    expect(fall.map(b => [b.unit.id, b.viewStart, b.viewEnd, b.cutLeft, b.cutRight])).toEqual([['u2', 1, 2, true, false], ['u3', 3, 3, false, true]])
    const spring = barsForView(bars, 'year', 'spring', yw)
    expect(spring.map(b => [b.unit.id, b.viewStart, b.viewEnd])).toEqual([['u1', 1, 3], ['u2', 4, 4]])
    expect(barsForView(bars, 'spring', 'fall', yw)).toEqual([])
  })
})

describe('board lanes', () => {
  const series: CurriculumSeries[] = [{ id: 's1', name: 'Super Phonics', publisher: '', strand: 'phonics', color: 'plum', kind: 'sequence', sort_order: 1, created_at: '' }, { id: 's2', name: 'Into Reading', publisher: '', strand: 'reading', color: 'blue', kind: 'sequence', sort_order: 2, created_at: '' }]
  const books: CurriculumBook[] = [{ id: 'b1', series_id: 's1', level_number: '2', title: '', status: 'confirmed', drive_folder_url: '', notes: '', created_at: '', updated_at: '' }, { id: 'b2', series_id: 's2', level_number: '2', title: '', status: 'confirmed', drive_folder_url: '', notes: '', created_at: '', updated_at: '' }]
  const pl = (id: string, book_id: string, term: 'fall' | 'spring' | 'year', grade = 2): CurriculumPlacement => ({ id, book_id, english_class: 'Daisy', grade, academic_year: '2027-2028', term, is_master: true, created_by: null, created_at: '', updated_at: '' })
  it('groups bars by strand in the fixed order and colours them by series', () => {
    const yw = yearWeeks(sems, '2027-2028')
    const units = [unit('u1'), { ...unit('u2'), book_id: 'b2' }]
    const lanes = boardLanes([pl('p2', 'b2', 'fall'), pl('p1', 'b1', 'fall')], [pace('a', 'u1', 1, 4, 'p1'), pace('b', 'u2', 1, 6, 'p2')], units, books, series, 'fall', yw)
    expect(lanes.map(l => l.strand)).toEqual(['phonics', 'reading'])
    expect(lanes[0].bars[0].color).toBe('#6B4C9A')
    expect(lanes[1].bars[0].viewEnd).toBe(6)   // a unit is as long as its suggested weeks
  })
})

describe('holidays and today', () => {
  const weeks = weekList('2027-08-30', '2027-09-24')
  it('marks a week with three or more away days', () => {
    const away = [{ date: '2027-09-14', reason: 'Chuseok' }, { date: '2027-09-15', reason: 'Chuseok' }, { date: '2027-09-16', reason: 'Chuseok' }, { date: '2027-09-21', reason: 'Trip' }]
    const h = holidayWeeks(away, weeks)
    expect(Array.from(h.entries())).toEqual([[3, 'Chuseok']])
  })
  it('places today inside its week', () => {
    expect(todayPosition(weeks, '2027-09-08')).toBe(2.4)   // Wednesday of week 2
    expect(todayPosition(weeks, '2027-09-12')).toBe(3)     // Sunday counts as the end of week 2
    expect(todayPosition(weeks, '2027-10-20')).toBeNull()
  })
})

describe('yearFor', () => {
  const sems = [
    { academic_year: '2025-2026', type: 'spring_mid', start_date: '2025-03-03', end_date: '2025-07-18' },
    { academic_year: '2025-2026', type: 'fall_mid', start_date: '2025-08-18', end_date: '2026-01-09' },
    { academic_year: '2026-2027', type: 'fall_mid', start_date: '2026-08-17', end_date: '2027-01-08' },
  ]
  it('finds the year a date or a month falls in', () => {
    expect(yearFor(sems, '2026-12-08')).toBe('2026-2027')
    expect(yearFor(sems, '2025-07-01', '2025-07-31')).toBe('2025-2026')
  })
  it('in the gap between terms gives nothing, or the latest year started when asked', () => {
    expect(yearFor(sems, '2026-07-30')).toBe('')
    expect(yearFor(sems, '2026-07-30', undefined, true)).toBe('2025-2026')
    expect(yearFor(sems, '2024-01-01', undefined, true)).toBe('2026-2027')
  })
})

describe('class plans', () => {
  it('reads only the school plan rows, not teachers\' old copies', () => {
    const rows = [pace('a', 'u1', 1, 2), { ...pace('t', 'u1', 1, 5), owner: 'teacher' as const }, pace('b', 'u2', 1, 2, 'p2')]
    expect(masterRows(rows, 'p1').map(r => r.id)).toEqual(['a'])
  })
  it('places an aim date as a teaching week, holiday weeks not counted', () => {
    const yw = { spring: weekList('2027-03-01', '2027-03-26'), fall: weekList('2027-08-30', '2027-09-24') }   // 4 + 4 weeks
    const none = { spring: new Set<number>(), fall: new Set<number>() }
    expect(aimWeek('2027-09-08', 'fall', yw, none)).toBe(2)
    expect(aimWeek('2027-09-08', 'fall', yw, { spring: new Set<number>(), fall: new Set([1]) })).toBe(1)
    expect(aimWeek('2027-09-08', 'year', yw, none)).toBe(6)
    expect(aimWeek('2027-03-10', 'fall', yw, none)).toBeNull()
    expect(aimWeek(null, 'fall', yw, none)).toBeNull()
  })
})

describe('review weeks', () => {
  const units3 = ['u1', 'u2', 'u3'].map((id, i) => ({ id, book_id: 'b', sort_order: i + 1, title: `Unit ${i + 1}`, summary: '', skill_tags: [], ccss_codes: [], default_weeks: 2, source: 'teacher', confirmed_by: null, confirmed_at: null, drive_folder_url: '', created_at: '', updated_at: '' })) as any
  const rv = (p: CurriculumPacing, review_weeks: number) => ({ ...p, review_weeks })
  it('puts a review block straight after its unit and starts the next unit after it', () => {
    const bars = layoutPacing([rv(pace('a', 'u1', 1, 2), 1), pace('b', 'u2', 2, 2)], units3)
    expect(bars.map(b => [b.unit.id, !!b.review, b.start, b.end])).toEqual([['u1', false, 1, 2], ['u1', true, 3, 3], ['u2', false, 4, 5]])
  })
  it('counts review weeks in the total', () => {
    expect(totalWeeks([rv(pace('a', 'u1', 1, 2), 1), rv(pace('b', 'u2', 2, 2), 0.5)])).toBe(5.5)
  })
  it('fits the units into what the review weeks leave of the term', () => {
    expect(fitToTerm([rv(pace('a', 'u1', 1, 2), 1), pace('b', 'u2', 2, 2), pace('c', 'u3', 3, 2)], 10).map(x => x.weeks)).toEqual([3, 3, 3])
  })
  it('reads a row from before review weeks existed as no review', () => {
    expect(layoutPacing([pace('a', 'u1', 1, 2)], units3).every(b => !b.review)).toBe(true)
  })
})

describe('the end of each section', () => {
  const mk = (titles: string[]) => {
    const us = titles.map((title, i) => ({ id: 'u' + i, book_id: 'b', sort_order: i + 1, title, summary: '', skill_tags: [], ccss_codes: [], default_weeks: 1, source: 'teacher', confirmed_by: null, confirmed_at: null, drive_folder_url: '', created_at: '', updated_at: '' })) as any[]
    return { us, rows: us.map((u, i) => pace('r' + i, u.id, i + 1, 1)) }
  }
  it('is the last unit of each run of a section in the plan', () => {
    const { us, rows } = mk(['Silent e · a_e', 'Silent e · i_e', 'Vowel Teams · ai ay', 'Vowel Teams · ee ea', 'R-Controlled · ar'])
    expect(sectionEnds(rows, us)).toEqual(['r1', 'r3', 'r4'])
  })
  it('is each module’s last story in an anthology', () => {
    const { us, rows } = mk(['M1 W1 · A', 'M1 W2 · B', 'M2 W1 · C'])
    expect(sectionEnds(rows, us)).toEqual(['r1', 'r2'])
  })
  it('is nothing for a book numbered by unit', () => {
    const { us, rows } = mk(['Unit 1 · Pack and Go', 'Unit 2 · My Garden'])
    expect(sectionEnds(rows, us)).toEqual([])
  })
})

describe('the curriculum start date', () => {
  // Spring 2028 starts Thursday 2 March; level testing first, books from a later date.
  const spring = weekList('2028-03-02', '2028-04-28')
  it('is the earliest one set on the half\u2019s semesters, or none', () => {
    expect(curriculumStart(sems, '2027-2028', 'spring')).toBeNull()
    const set = sems.map(x => x.type === 'spring_final' ? { ...x, curriculum_start_date: '2028-03-20' } : x)
    expect(curriculumStart(set, '2027-2028', 'spring')).toBe('2028-03-20')
    expect(curriculumStart(set, '2027-2028', 'fall')).toBeNull()
  })
  it('makes the weeks before it weeks without books', () => {
    const h = holidayWeeks([], spring, '2028-03-20')   // week 1 is Monday 28 Feb
    expect(Array.from(h.keys())).toEqual([1, 2, 3])
    expect(h.get(1)).toBe('Before the curriculum starts')
  })
  it('counts a week the books start late in (Thursday) as gone, and one they start early in (Tuesday) as taught', () => {
    expect(Array.from(holidayWeeks([], spring, '2028-03-16').keys())).toEqual([1, 2, 3])
    expect(Array.from(holidayWeeks([], spring, '2028-03-14').keys())).toEqual([1, 2])
  })
  it('keeps a real holiday\u2019s name in a week before the start', () => {
    const away = ['2028-03-06', '2028-03-07', '2028-03-08'].map(date => ({ date, reason: 'Spring break' }))
    expect(holidayWeeks(away, spring, '2028-03-20').get(2)).toBe('Spring break')
  })
})

import { planModules, planModuleKeys } from '../curriculumPacing'
describe('planModules', () => {
  const u = (id: string, title: string) => ({ id, title } as CurriculumUnit)
  const units = [u('a', 'M9 W1 · Story'), u('b', 'M9 W2 · Story'), u('c', 'M10 W1 · Story'), u('d', 'M1 W1 · Story'), u('e', 'M3 W1 · Story'), u('f', 'M4 W2 · Story'), u('g', 'Unit 3 · Plain')]
  const r = (unit_id: string, sort_order: number, owner: 'master' | 'teacher' = 'master') => ({ id: unit_id + owner, placement_id: 'p', unit_id, sort_order, weeks: 1, owner } as CurriculumPacing)
  it('names the modules on a plan as ranges', () => {
    expect(planModules([r('a', 0), r('b', 1), r('c', 2)], units)).toBe('M9–M10')
    expect(planModules([r('d', 0), r('e', 1), r('f', 2), r('a', 3)], units)).toBe('M1, M3–M4, M9')
    expect(planModules([r('c', 0)], units)).toBe('M10')
  })
  it('ignores units with no module, teacher rows, and an empty plan', () => {
    expect(planModules([r('g', 0)], units)).toBe('')
    expect(planModules([], units)).toBe('')
    expect(planModules([r('a', 0), r('c', 1, 'teacher')], units)).toBe('M9')
  })
  it('lists the module keys in order, once each', () => {
    expect(planModuleKeys([r('f', 0), r('d', 1), r('e', 2), r('e', 3)], units)).toEqual(['M1', 'M3', 'M4'])
    expect(planModuleKeys([r('g', 0), r('a', 1, 'teacher')], units)).toEqual([])
  })
})
