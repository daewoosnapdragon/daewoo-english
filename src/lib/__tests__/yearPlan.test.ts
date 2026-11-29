import { describe, it, expect } from 'vitest'
import { barSlack, changedWeeks, columnOfTeaching, growBar, moveBoundary, pullEnd, moveUnits, shareChange, slideBar, snapDelta, spreadEvenly, teachingAtColumn, tradeBars } from '../yearPlan'

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)

describe('stretching a book', () => {
  it('shares the new length evenly in half weeks and keeps the total', () => {
    expect(spreadEvenly(36, 12)).toEqual(Array(12).fill(3))
    const w = spreadEvenly(30, 12)
    expect(sum(w)).toBe(30)
    expect(w.every(x => x === 2.5)).toBe(true)
    const odd = spreadEvenly(31, 12)
    expect(sum(odd)).toBe(31)
    expect(odd.every(x => x === 2.5 || x === 3)).toBe(true)
  })
  it('never gives a unit less than half a week', () => {
    expect(spreadEvenly(2, 12)).toEqual(Array(12).fill(0.5))
    expect(spreadEvenly(-4, 3)).toEqual([0.5, 0.5, 0.5])
  })
  it('rounds the length to the half week', () => {
    expect(sum(spreadEvenly(10.3, 4))).toBe(10.5)
  })
  it('has nothing to share among no units', () => {
    expect(spreadEvenly(10, 0)).toEqual([])
  })
})

describe('moving the line after a unit', () => {
  it('makes that unit longer or shorter', () => {
    expect(moveBoundary([2, 2, 2], 0, 1)).toEqual([3, 2, 2])
    expect(moveBoundary([2, 2, 2], 1, -0.5)).toEqual([2, 1.5, 2])
  })
  it('pushes the later units along instead of squeezing the next one', () => {
    const w = moveBoundary([2, 2, 2], 0, 3)
    expect(w).toEqual([5, 2, 2])
    expect(sum(w)).toBe(9)
  })
  it('stops at half a week', () => {
    expect(moveBoundary([2, 2, 2], 0, -5)).toEqual([0.5, 2, 2])
  })
  it('moves in half weeks', () => {
    expect(moveBoundary([2, 2], 0, 0.3)).toEqual([2.5, 2])
  })
  it('moves the last unit’s end too, and ignores a unit that is not there', () => {
    expect(moveBoundary([2, 2], 1, 1)).toEqual([2, 3])
    expect(moveBoundary([2, 2], 2, 1)).toEqual([2, 2])
  })
})

describe('pointer to teaching weeks', () => {
  const none = new Set<number>()
  it('counts columns as weeks when there are no holidays', () => {
    expect(teachingAtColumn(0, none, 10)).toBe(0)
    expect(teachingAtColumn(3.5, none, 10)).toBe(3.5)
    expect(teachingAtColumn(12, none, 10)).toBe(10)
    expect(teachingAtColumn(-2, none, 10)).toBe(0)
  })
  it('skips holiday columns', () => {
    const hol = new Set([2])
    expect(teachingAtColumn(1, hol, 10)).toBe(1)
    expect(teachingAtColumn(1.5, hol, 10)).toBe(1)   // inside the holiday column
    expect(teachingAtColumn(3, hol, 10)).toBe(2)
    expect(teachingAtColumn(3.5, hol, 10)).toBe(2.5)
  })
  it('finds the column a teaching week ends in', () => {
    const hol = new Set([2])
    expect(columnOfTeaching(1, hol, 10)).toBe(1)
    expect(columnOfTeaching(2, hol, 10)).toBe(3)
    expect(columnOfTeaching(2.5, hol, 10)).toBe(4)
    expect(columnOfTeaching(0.5, none, 10)).toBe(1)
    expect(columnOfTeaching(12, none, 10)).toBe(12)  // past the view: counted on
  })
})

describe('what a drag changes', () => {
  it('lists only the rows whose weeks moved', () => {
    const rows = [{ id: 'a', sort_order: 1, weeks: 2 }, { id: 'b', sort_order: 2, weeks: 2 }, { id: 'c', sort_order: 3, weeks: 2 }]
    expect(changedWeeks(rows, [2, 3, 1])).toEqual([{ id: 'b', weeks: 3 }, { id: 'c', weeks: 1 }])
    expect(changedWeeks(rows, [2, 2, 2])).toEqual([])
  })
  it('goes by sort order, not array order', () => {
    const rows = [{ id: 'b', sort_order: 2, weeks: 2 }, { id: 'a', sort_order: 1, weeks: 2 }]
    expect(changedWeeks(rows, [3, 2])).toEqual([{ id: 'a', weeks: 3 }])
  })
})

// ─── Meeting mode helpers ───
import { fillYearWeeks, lastYearFor, levelForAll, levelTestDates, moduleGroups, pickLabel, unitAt, unitLabels, unitsInRange } from '../yearPlan'
import type { CurriculumPlacement } from '../curriculumPacing'

const pl = (id: string, book_id: string, english_class: string, grade: number, academic_year: string, term: 'spring' | 'fall' | 'year', is_master = true): CurriculumPlacement =>
  ({ id, book_id, english_class, grade, academic_year, term, is_master, aim_date: null, created_by: null, created_at: '', updated_at: '' })

describe('what the class used last year', () => {
  const pls = [
    pl('a', 'rrb1p', 'Daisy', 2, '2026', 'fall'), pl('b', 'rrb1', 'Daisy', 2, '2026', 'spring'),
    pl('c', 'sp3', 'Daisy', 1, '2026', 'year'), pl('d', 'rrb3', 'Daisy', 3, '2026', 'fall'),
    pl('e', 'rrb2', 'Lily', 2, '2026', 'fall'), pl('f', 'rrb2', 'Daisy', 2, '2025', 'fall'), pl('g', 'x', 'Daisy', 2, '2026', 'fall', false),
  ]
  const all = () => true
  it('looks one grade lower in the same class for G2 to G5, spring before year before fall', () => {
    const r = lastYearFor(pls, 'Daisy', 3, '2026', all)
    expect(r.grade).toBe(2)
    expect(r.placements.map(p => p.id)).toEqual(['b', 'a'])
  })
  it('looks at last year’s grade 1 for a new grade 1', () => {
    const r = lastYearFor(pls, 'Daisy', 1, '2026', all)
    expect(r.grade).toBe(1)
    expect(r.placements.map(p => p.id)).toEqual(['c'])
  })
  it('keeps only the strand asked for', () => {
    expect(lastYearFor(pls, 'Daisy', 3, '2026', p => p.book_id === 'rrb1').placements.map(p => p.id)).toEqual(['b'])
  })
  it('has nothing without a previous year', () => {
    expect(lastYearFor(pls, 'Daisy', 3, '', all).placements).toEqual([])
  })
})

describe('the year’s weeks, real or assumed', () => {
  const springOnly = [
    { academic_year: '2027-2028', type: 'spring_mid', start_date: '2027-03-02', end_date: '2027-04-30' },
    { academic_year: '2027-2028', type: 'spring_final', start_date: '2027-05-03', end_date: '2027-07-16' },
  ]
  it('keeps real spring weeks and assumes 18 fall weeks from the fourth Monday of August', () => {
    const r = fillYearWeeks(springOnly, '2027-2028')
    expect(r.assumed).toEqual({ spring: false, fall: true })
    expect(r.yw.spring[0].monday).toBe('2027-03-01')
    expect(r.yw.fall[0].monday).toBe('2027-08-23')
    expect(r.yw.fall).toHaveLength(18)
  })
  it('assumes both halves when the year has no dates', () => {
    const r = fillYearWeeks([], '2027-2028')
    expect(r.assumed).toEqual({ spring: true, fall: true })
    expect(r.yw.spring[0].monday).toBe('2027-03-01')
    expect(r.yw.spring).toHaveLength(20)
    expect(r.yw.fall).toHaveLength(18)
  })
})

describe('level tests', () => {
  it('are the end dates of the grading periods, in date order, labelled', () => {
    const sems = [
      { academic_year: '2027', type: 'fall_mid', start_date: '2027-08-23', end_date: '2027-10-15' },
      { academic_year: '2027', type: 'spring_mid', start_date: '2027-03-02', end_date: '2027-04-30' },
      { academic_year: '2027', type: 'spring_final', start_date: '2027-05-03', end_date: '2027-07-16' },
      { academic_year: '2027', type: 'fall_final', start_date: '2027-10-18', end_date: null },
      { academic_year: '2026', type: 'spring_mid', start_date: '2026-03-02', end_date: '2026-04-30' },
    ]
    expect(levelTestDates(sems, '2027')).toEqual([
      { label: 'Spring midterm', date: '2027-04-30' }, { label: 'Spring final', date: '2027-07-16' }, { label: 'Fall midterm', date: '2027-10-15' },
    ])
  })
})

describe('Into Reading modules', () => {
  it('groups stories of one module and names it from the summary', () => {
    const g = moduleGroups([
      { title: 'M7 W1 · Storm Report', summary: 'Opinion Writing. Module 7 · The Big Outdoors, week 1, paired with Sam & Dave Dig a Hole.' },
      { title: 'M7 W1 · Sam & Dave Dig a Hole', summary: '' },
      { title: 'M7 W2 · Next', summary: '' },
      { title: 'M8 W1 · Other', summary: 'No module name here.' },
      { title: 'Review week', summary: '' },
    ])
    expect(g).toEqual([
      { key: 'M7', label: 'M7 · The Big Outdoors', from: 0, to: 2 },
      { key: 'M8', label: 'M8', from: 3, to: 3 },
      { key: 'Review week', label: 'Review week', from: 4, to: 4 },
    ])
  })
})

describe('the unit at a week', () => {
  it('is the unit running then, nothing before the start, done after the end', () => {
    expect(unitAt([3, 3, 3], 0)).toBeNull()
    expect(unitAt([3, 3, 3], 0.5)).toBe(0)
    expect(unitAt([3, 3, 3], 3)).toBe(0)
    expect(unitAt([3, 3, 3], 3.5)).toBe(1)
    expect(unitAt([3, 3, 3], 10)).toBe('done')
  })
})

// ─── Review fixes ───
import { classKey, teachingAtColumnOpen } from '../yearPlan'

describe('dragging past the last week', () => {
  it('keeps counting weeks beyond the last column', () => {
    const hol = new Set([2])
    expect(teachingAtColumnOpen(10, hol, 10)).toBe(9)
    expect(teachingAtColumnOpen(13.5, hol, 10)).toBe(12.5)
    expect(teachingAtColumnOpen(3.5, hol, 10)).toBe(2.5)
  })
})

describe('the class keys', () => {
  const k = (over: Partial<Parameters<typeof classKey>[0]>) => classKey({ key: 'ArrowRight', alt: false, ctrl: false, meta: false, shift: false, defaultPrevented: false, inField: false, onGrip: false, dialogOpen: false, panelOpen: false, present: false, ...over })
  it('switch class with plain arrows', () => {
    expect(k({})).toBe('next')
    expect(k({ key: 'ArrowLeft' })).toBe('prev')
  })
  it('leave the arrows alone with a modifier (browser Back), when already handled, or in a field, a dialog, a handle or an open form', () => {
    expect(k({ alt: true })).toBeNull()
    expect(k({ meta: true })).toBeNull()
    expect(k({ ctrl: true })).toBeNull()
    expect(k({ shift: true })).toBeNull()
    expect(k({ defaultPrevented: true })).toBeNull()
    expect(k({ inField: true })).toBeNull()
    expect(k({ dialogOpen: true })).toBeNull()
    expect(k({ onGrip: true })).toBeNull()
    expect(k({ panelOpen: true })).toBeNull()
  })
  it('leave Present with Esc, but not from inside a field', () => {
    expect(k({ key: 'Escape', present: true })).toBe('exit')
    expect(k({ key: 'Escape', present: true, inField: true })).toBeNull()
    expect(k({ key: 'Escape', present: false })).toBeNull()
    expect(k({ key: 'a' })).toBeNull()
  })
})

// ─── Bar labels ───
import { unitLabel } from '../yearPlan'

describe('what a unit bar says', () => {
  it('shows a phonics unit by its pattern, not its section', () => {
    expect(unitLabel('Closed Syllables · Consonant Digraphs: sh', true)).toBe('sh')
    expect(unitLabel('Closed Syllables · CVC & VC Words: Short a', true)).toBe('Short a')
    expect(unitLabel('Alphabet · Set 1: a, b, t, s, m', true)).toBe('a b t s m')
    expect(unitLabel('Closed Syllables · Morphology: Suffix -ed', true)).toBe('-ed')
    expect(unitLabel('Closed Syllables · <all> spells /ŏl/', true)).toBe('all → /ŏl/')
    expect(unitLabel('Closed Syllables · Review Together', true)).toBe('Review')
  })
  it('reads a colon inside brackets as part of the pattern', () => {
    expect(unitLabel('Closed Syllables · -ng and -nk (& new grapheme: ng)', true)).toBe('-ng and -nk')
    expect(unitLabel('Closed Syllables · Exceptions: ild, old, ost, ind, olt', true)).toBe('ild old ost ind olt')
  })
  it('shows other units by their badge, a School Link as SL, else the name', () => {
    expect(unitLabel('Unit 4 · Pack and Go', false)).toBe('Unit 4')
    expect(unitLabel('School Link 2', false)).toBe('SL 2')
    expect(unitLabel('M3 W1 · Clark the Shark', false)).toBe('M3 W1')
    expect(unitLabel('Review week', false)).toBe('Review week')
  })
})

describe('a range of units', () => {
  const list = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id }))
  const ids = (xs: { id: string }[]) => xs.map(x => x.id).join('')
  it('keeps the units from one to the other, both included, in the list order', () => {
    expect(ids(unitsInRange(list, 'b', 'd'))).toBe('bcd')
    expect(ids(unitsInRange(list, 'c', 'c'))).toBe('c')
  })
  it('reads the ends either way round', () => {
    expect(ids(unitsInRange(list, 'd', 'b'))).toBe('bcd')
  })
  it('runs to the end of the list from an unknown or empty end', () => {
    expect(ids(unitsInRange(list, 'c', ''))).toBe('cde')
    expect(ids(unitsInRange(list, '', 'b'))).toBe('ab')
  })
})

describe('labels that fit a bar', () => {
  it('offers a phonics pattern and then a shorter form', () => {
    expect(unitLabels('Closed Syllables · Beginning /k/ spelling rule', true)).toEqual(['Beginning /k/ spelling rule', '/k/ c k'])
    expect(unitLabels('Closed Syllables · Consonant Digraphs: sh', true)).toEqual(['sh'])
  })
  it('shortens a pattern with no set short form by dropping the filler words', () => {
    expect(unitLabels('Morphology · Prefixes up- and down-', true)).toEqual(['Prefixes up- and down-', 'up- down-'])
  })
  it('offers numbered units and School Links in shorter and shorter forms', () => {
    expect(unitLabels('Unit 4 · Pack and Go', false)).toEqual(['Unit 4', 'U4', '4'])
    expect(unitLabels('School Link 2', false)).toEqual(['School Link 2', 'SL 2', 'SL'])
  })
  it('takes the longest label that fits, else the shortest', () => {
    const w = (t: string) => t.length * 6
    expect(pickLabel(['Unit 4', 'U4', '4'], 20, w)).toBe('U4')
    expect(pickLabel(['Unit 4', 'U4', '4'], 3, w)).toBe('4')
  })
  it('gives every bar of a kind the same form: the longest that fits all of them', () => {
    const w = (t: string) => t.length * 6
    expect(levelForAll([['Unit 9', 'U9', '9'], ['Unit 10', 'U10', '10']], [40, 40], w)).toBe(1)
    expect(levelForAll([['Unit 9', 'U9', '9'], ['Unit 10', 'U10', '10']], [60, 60], w)).toBe(0)
  })
})

describe('sliding one unit', () => {
  it('keeps the unit\u2019s length: the unit before takes the time, the unit after gives it back', () => {
    const w = moveUnits([2, 2, 2, 2], 2, 2, 1)
    expect(w).toEqual([2, 3, 2, 1])
    expect(sum(w)).toBe(8)
  })
  it('moves earlier the same way', () => {
    expect(moveUnits([2, 2, 2, 2], 2, 2, -1)).toEqual([2, 1, 2, 3])
  })
  it('stops when a neighbour is down to half a week', () => {
    expect(moveUnits([2, 2, 2, 2], 2, 2, 5)).toEqual([2, 3.5, 2, 0.5])
    expect(moveUnits([2, 2, 2, 2], 2, 2, -5)).toEqual([2, 0.5, 2, 3.5])
  })
  it('moves the book\u2019s end when the last unit slides', () => {
    expect(moveUnits([2, 2, 2], 2, 2, 1)).toEqual([2, 3, 2])
  })
  it('slides a run of units together', () => {
    expect(moveUnits([2, 2, 2, 2], 1, 2, 0.5)).toEqual([2.5, 2, 2, 1.5])
  })
  it('leaves the first unit where the book starts, and moves in half weeks', () => {
    expect(moveUnits([2, 2], 0, 0, 1)).toEqual([2, 2])
    expect(moveUnits([2, 2, 2], 1, 1, 0.3)).toEqual([2.5, 2, 1.5])
  })
})

describe('whole-week steps', () => {
  it('moves and spreads in whole weeks when step is 1', () => {
    expect(moveBoundary([2, 2, 2], 0, 0.6, 1)).toEqual([3, 2, 2])
    expect(moveBoundary([2, 2], 0, -5, 1)).toEqual([1, 2])
    expect(moveUnits([2, 2, 2], 1, 1, 1, 1)).toEqual([3, 2, 1])
    expect(spreadEvenly(5, 2, 1)).toEqual([2, 3])
  })
  it('whole-week drags never grow a half-week unit or run against the pointer', () => {
    // A 0.5-week unit before the slid one: dragging left cannot shrink it, so nothing moves (never right).
    expect(moveUnits([0.5, 2, 2], 1, 1, -1, 1)).toEqual([0.5, 2, 2])
    expect(moveUnits([0.5, 2, 2], 1, 1, -3, 1)).toEqual([0.5, 2, 2])
    expect(moveUnits([0.5, 2, 2], 1, 1, 1, 1)).toEqual([1.5, 2, 1])
    // A 0.5-week unit after it: dragging right cannot take from it, so nothing moves (never left).
    expect(moveUnits([2, 2, 0.5], 1, 1, 1, 1)).toEqual([2, 2, 0.5])
    expect(moveUnits([2, 2, 0.5], 1, 1, -1, 1)).toEqual([1, 2, 1.5])
    // A 1.5-week neighbour gives what it can above one week.
    expect(moveUnits([1.5, 2, 2], 1, 1, -1, 1)).toEqual([1, 2, 2.5])
    for (const d of [-3, -2, -1, 1, 2, 3]) for (const w of [[0.5, 2, 0.5], [0.5, 0.5, 0.5], [1.5, 1, 0.5]]) {
      const out = moveUnits(w, 1, 1, d, 1)
      expect(Math.sign(out[0] - w[0]) * Math.sign(d)).toBeGreaterThanOrEqual(0)
      expect(Math.min(...out.map((x, i) => x - Math.min(1, w[i])))).toBeGreaterThanOrEqual(0)
    }
    // Shrinking the line after a 0.5-week unit leaves it 0.5; lengthening goes by whole weeks.
    expect(moveBoundary([0.5, 2], 0, -1, 1)).toEqual([0.5, 2])
    expect(moveBoundary([0.5, 2], 0, 1, 1)).toEqual([1.5, 2])
    expect(moveBoundary([1.5, 2], 0, -1, 1)).toEqual([1, 2])
  })
  it('squeezing a book with half-week units never makes it longer', () => {
    const was = [0.5, 2, 2]
    for (let t = 0; t <= 4; t++) expect(sum(spreadEvenly(t, 3, 1, was))).toBeLessThanOrEqual(4.5)
    expect(spreadEvenly(2, 3, 1, was)).toEqual([0.5, 1, 1])
    expect(spreadEvenly(1, 3, 1, [0.5, 0.5, 0.5])).toEqual([0.5, 0.5, 0.5])
    expect(spreadEvenly(4, 3, 1, was)).toEqual([1, 1, 2])
    expect(spreadEvenly(2, 3, 1, [0.5, 0.5, 2])).toEqual([0.5, 0.5, 1])
    expect(spreadEvenly(2, 3, 1, [2, 2, 2])).toEqual([1, 1, 1])
  })
})

import { withinRoom } from '../yearPlan'
describe('withinRoom (the term end is a hard stop)', () => {
  const grow = (w: number[]) => (d: number) => [w[0] + d, ...w.slice(1)]
  it('lets a move through when it fits', () => expect(withinRoom(grow([2, 2]), 2, [2, 2], 3)).toEqual([4, 2]))
  it('takes the move back to what fits', () => expect(withinRoom(grow([2, 2]), 5, [2, 2], 2)).toEqual([4, 2]))
  it('no room: nothing grows', () => expect(withinRoom(grow([2, 2]), 3, [2, 2], 0)).toEqual([2, 2]))
  it('a book already past the end may still shrink', () => expect(withinRoom(grow([2, 2]), -1, [2, 2], -3)).toEqual([1, 2]))
})

describe('novel chapters', () => {
  it('are labelled by chapter, with shorter fallbacks, not by week', async () => {
    const { unitLabels, unitLabel } = await import('@/lib/yearPlan')
    expect(unitLabel('Week 1 · Ch 1 Pack', false)).toBe('Ch 1 Pack')
    expect(unitLabels('Week 1 · Ch 2 Watch', false)).toEqual(['Ch 2 Watch', 'Ch 2', '2'])
    expect(unitLabels('Unit 3 · Animals', false)).toEqual(['Unit 3', 'U3', '3'])
    expect(unitLabels('Ch 1 · Pack', false)).toEqual(['Ch 1 Pack', 'Ch 1', '1'])
  })
  it('a week is not a section, so two chapters of one week are two bars', async () => {
    const { sectionKey } = await import('@/lib/curriculumPacing')
    expect(sectionKey('Week 1 · Ch 1 Pack')).toBe('other')
    expect(sectionKey('Ch 2 · Watch')).toBe('other')
    expect(sectionKey('M4 W1 · Being a Good Friend')).toBe('M4')
  })
})

describe('Class plans bars: each edge moves one thing', () => {
  const ends = (w: number[]) => w.reduce<number[]>((a, x) => [...a, (a[a.length - 1] ?? 0) + x], [])
  it('shares a bar’s change a step at a time, from the edge, and stops at its floors', () => {
    expect(shareChange([2, 2, 2], 2, 1, 'end')).toEqual([2, 3, 3])
    expect(shareChange([2, 2, 2], 2, 1, 'start')).toEqual([3, 3, 2])
    expect(shareChange([2, 2, 2], -4, 1)).toEqual([1, 1, 1])
    expect(shareChange([1, 0.5, 1], -1, 1)).toEqual([1, 0.5, 1])
    expect(shareChange([1, 1], -1, { step: 1, min: 0.5 })).toEqual([0.5, 0.5])
    expect(shareChange([2, 2], 1.5, 1)).toEqual([2, 3.5])
    expect(barSlack([3, 1, 0.5], 1)).toBe(2)
  })
  it('trades time between a bar and the next one only: the total and every later bar stay put', () => {
    const w = [2, 2, 2, 2]
    const right = tradeBars(w, [1, 1], [2, 2], 1)
    expect(right).toEqual([2, 3, 1, 2])
    expect(sum(right)).toBe(sum(w))
    expect(ends(right).slice(2)).toEqual(ends(w).slice(2))
    expect(tradeBars(w, [1, 1], [2, 2], -1)).toEqual([2, 1, 3, 2])
    // A module of stories (half weeks) next to another: each shares its change.
    const m = tradeBars([1, 1, 1, 1, 1, 1, 3], [0, 2], [3, 5], 1, 0.5, 0.5)
    expect(m).toEqual([1, 1.5, 1.5, 0.5, 0.5, 1, 3])
    expect(m[6]).toBe(3)
    expect(sum(m.slice(0, 6))).toBe(6)
  })
  it('stops a trade where a bar is down to one step (or its own shorter length)', () => {
    expect(tradeBars([2, 2, 2], [0, 0], [1, 1], 5)).toEqual([3, 1, 2])
    expect(tradeBars([2, 2, 2], [0, 0], [1, 1], -5)).toEqual([1, 3, 2])
    expect(tradeBars([2, 0.5, 2], [0, 0], [1, 1], 1)).toEqual([2, 0.5, 2])
  })
  it('end grip: only the last bar changes length; the others keep their length and place', () => {
    const w = [2, 2, 2, 1, 1, 1]
    const g = growBar(w, [3, 5], 3, 1)
    expect(g).toEqual([2, 2, 2, 2, 2, 2])
    expect(g.slice(0, 3)).toEqual(w.slice(0, 3))
    expect(growBar(w, [3, 5], -2, 1)).toEqual(w)
    expect(growBar([3, 3, 3], [2, 2], -5, 1)).toEqual([3, 3, 1])
    // Where the class is (lo) inside the last bar: only units from it change.
    expect(growBar([2, 2, 2], [0, 2], 2, 1, 2)).toEqual([2, 2, 4])
  })
  it('slides a bar keeping its length: the bar before fills and the bar after gives the time, so later bars stay put', () => {
    const w = [2, 2, 2, 2, 2]
    const s = slideBar(w, [0, 0], [1, 2], [3, 3], 1)
    expect(s).toEqual([3, 2, 2, 1, 2])
    expect(s.slice(1, 3)).toEqual([2, 2])
    expect(ends(s).slice(3)).toEqual(ends(w).slice(3))
    expect(slideBar(w, [0, 0], [1, 2], [3, 3], -5)).toEqual([1, 2, 2, 3, 2])
    expect(slideBar(w, [0, 0], [1, 2], [3, 3], 5)).toEqual([3, 2, 2, 1, 2])
    // A section before (several units) shares its change.
    expect(slideBar([1, 1, 1, 2, 3], [0, 2], [3, 3], [4, 4], 2, { step: 1, min: 0.5 }, 1)).toEqual([1, 2, 2, 2, 1])
    // The last bar: the book's end moves. The first bar does not slide.
    expect(slideBar(w, [0, 3], [4, 4], null, 2)).toEqual([2, 2, 3, 3, 2])
    expect(slideBar(w, null, [0, 0], [1, 1], 2)).toEqual(w)
  })
  it('snaps an edge exactly onto the semester break from either side, within three quarters of a week', () => {
    expect(snapDelta(14.5, 2.7, [17])).toBe(2.5)
    expect(snapDelta(19.5, -2.1, [17])).toBe(-2.5)
    expect(snapDelta(14, 2.3, [17])).toBe(3)
    expect(snapDelta(14, 2.2, [17])).toBe(2)
    expect(snapDelta(14, 3.6, [17])).toBe(3)
    expect(snapDelta(14, 3.8, [17])).toBe(4)
    expect(snapDelta([10, 12.5], 4.2, [17])).toBe(4.5)
    expect(snapDelta(14, 2.3, [Infinity])).toBe(2)
  })
})

describe('the end grip on a book past its term', () => {
  it('shrinks the hidden units past the cut first, then the last bar that shows', () => {
    // Bars: [0..1] (shows, the cut falls in it), [2..3] hidden past the term end.
    const w = [2, 2, 3, 3]
    const a = pullEnd(w, [0, 1], [2, 3], -3, 1)
    expect(a.done).toBe(-3)
    expect(a.weeks.slice(0, 2)).toEqual([2, 2])
    expect(sum(a.weeks.slice(2))).toBe(3)
    expect(pullEnd(w, [0, 1], [2, 3], -6, 1)).toEqual({ weeks: [1, 1, 1, 1], done: -6 })
    // Everything at its floor: it takes only what it can.
    expect(pullEnd(w, [0, 1], [2, 3], -9, 1).done).toBe(-6)
  })
  it('grows only the bar that shows, and says when nothing could be taken', () => {
    expect(pullEnd([2, 2, 3], [0, 1], [2, 2], 2, 1)).toEqual({ weeks: [3, 3, 3], done: 2 })
    expect(pullEnd([1, 1], [1, 1], null, -2, 1)).toEqual({ weeks: [1, 1], done: 0 })
    // Where the class is stays put, even in the hidden units.
    expect(pullEnd([2, 2, 3], [0, 1], [2, 2], -3, 1, 1, 2).weeks).toEqual([2, 2, 1])
  })
})

describe('snapping never pulls an edge against the drag', () => {
  it('skips a target behind the way the edge is moving', () => {
    expect(snapDelta(16.8, -0.3, [17])).toBe(-0)
    expect(snapDelta(17.2, 0.3, [17])).toBe(0)
    expect(snapDelta(16.8, 0.3, [17])).toBe(0.2)
    // An edge on the break stays on it until it is dragged more than three quarters of a week away.
    expect(snapDelta(17, 0.5, [17])).toBe(0)
    expect(snapDelta(17, 0.8, [17])).toBe(1)
  })
})
