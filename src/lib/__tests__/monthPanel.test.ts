import { describe, it, expect } from 'vitest'
import { daysPerWeek, monthCards, touchesMonth } from '../monthPanel'
import type { ClassBook, BookUnit } from '../planLinks'
import type { CurriculumPacing } from '../curriculumPacing'
import type { PlanDay } from '../lessonSync'

const mondays = ['2026-11-23', '2026-11-30', '2026-12-07']
const unit = (id: string, objectives = [] as BookUnit['objectives']): BookUnit => ({ id, name: 'Name ' + id, badge: 'Unit ' + id, summary: '', ccss: [], lessons: [], files: [], objectives, bankFromLessons: false })
const book = (units: BookUnit[]): ClassBook => ({ placement_id: 'p', book_id: 'b', label: 'Reading', level: '', name: 'Book', color: '#000', units })
const prow = (unit_id: string, sort_order: number, weeks = 1): CurriculumPacing => ({ id: unit_id, placement_id: 'p', unit_id, sort_order, weeks, owner: 'master', created_at: '', updated_at: '' })
const ld = (date: string, unit_id: string, placement_id: string | null = null) => ({ date, unit_id, lesson_id: null, placement_id })
const pd = (placement: string | null): PlanDay => ({ subjects: placement ? [{ label: 'R', content: '', placement_id: placement }] : [], objective: '', notes: '' })
const input = (over: any = {}) => ({
  books: [book([unit('u1'), unit('u2')])],
  drawn: new Map([['p', { start: 1, weeks: [1, 1] }]]),
  rows: new Map([['p', [prow('u1', 1), prow('u2', 2)]]]),
  teachingWeekMondays: mondays, linked: [], monthFirst: '2026-12-01', monthLast: '2026-12-31', dpw: () => 5, unitsInBook: () => 2, ...over,
})

describe('daysPerWeek', () => {
  const none = () => false
  it('takes the weekdays the book had in the latest full week', () => {
    const weeks = { '2026-11-16': [pd('p'), pd(null), pd('p'), pd(null), pd('p')], '2026-11-23': [pd(null), pd(null), pd(null), pd(null), pd(null)] }
    expect(daysPerWeek(weeks, 'p', '2026-11-30', none, 4)).toBe(3)
  })
  it('falls back to school days', () => expect(daysPerWeek({}, 'p', '2026-11-30', none, 4)).toBe(4))
  it('skips a week with a day off', () => {
    const weeks = { '2026-11-09': [pd('p'), pd('p'), pd('p'), pd('p'), pd(null)], '2026-11-16': [pd('p'), pd(null), pd(null), pd(null), pd(null)] }
    expect(daysPerWeek(weeks, 'p', '2026-11-30', d => d === '2026-11-18', 5)).toBe(4)
  })
  it('ignores weeks after the cut-off', () => {
    const weeks = { '2026-12-07': [pd('p'), pd('p'), pd(null), pd(null), pd(null)] }
    expect(daysPerWeek(weeks, 'p', '2026-11-30', none, 4)).toBe(4)
  })
})

describe('touchesMonth', () => {
  it('a week with December days touches December', () => expect(touchesMonth({ start: 1, weeks: 1 }, mondays, '2026-12-01', '2026-12-31')).toBe(true))
  it('the week before does not', () => expect(touchesMonth({ start: 0, weeks: 1 }, mondays, '2026-12-01', '2026-12-31')).toBe(false))
  it('fractions round out to whole weeks', () => expect(touchesMonth({ start: 2.5, weeks: 0.5 }, mondays, '2026-12-01', '2026-12-31')).toBe(true))
  it('weeks past the list do not touch', () => expect(touchesMonth({ start: 3, weeks: 1 }, mondays, '2026-12-01', '2026-12-31')).toBe(false))
})

describe('monthCards', () => {
  it('lists live units in plan order with N and n', () => {
    const [g] = monthCards(input())
    expect(g.cards.map(c => [c.unitId, c.state, c.N, c.n, c.carryOver])).toEqual([['u1', 'live', 5, 0, 0], ['u2', 'live', 5, 0, 0]])
    expect(g.cards[0]).toMatchObject({ placementId: 'p', badge: 'Unit u1', name: 'Name u1' })
    expect(g.notOnPlan).toBe(0)
  })
  it('a unit drawn after the month is next, after live ones', () => {
    const [g] = monthCards(input({
      books: [book([unit('u1'), unit('u2'), unit('u3')])],
      drawn: new Map([['p', { start: 1, weeks: [1, 1, 1] }]]),
      rows: new Map([['p', [prow('u1', 1), prow('u2', 2), prow('u3', 3)]]]),
      teachingWeekMondays: [...mondays, '2026-12-14'], monthLast: '2026-12-09',
    }))
    expect(g.cards.map(c => [c.unitId, c.state])).toEqual([['u1', 'live'], ['u2', 'live'], ['u3', 'next']])
  })
  it('carries over unfinished days from before the month', () => {
    const linked = ['2026-11-02', '2026-11-03', '2026-11-04'].map(d => ld(d, 'u1'))
    const c = monthCards(input({ linked }))[0].cards.find(x => x.unitId === 'u1')!
    expect(c).toMatchObject({ n: 3, N: 5, carryOver: 2, state: 'live' })
  })
  it('five days makes it placed, listed last', () => {
    const linked = ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06'].map(d => ld(d, 'u1'))
    const g = monthCards(input({ linked }))[0]
    expect(g.cards.map(c => [c.unitId, c.state, c.carryOver])).toEqual([['u2', 'live', 0], ['u1', 'placed', 0]])
  })
  it('counts distinct days and respects placement_id', () => {
    const linked = [ld('2026-11-02', 'u1'), ld('2026-11-02', 'u1', 'p'), ld('2026-11-03', 'u1', 'other')]
    expect(monthCards(input({ linked }))[0].cards[0].n).toBe(1)
  })
  it('an unfinished unit whose span ended before the month stays live', () => {
    const [g] = monthCards(input({ drawn: new Map([['p', { start: 0, weeks: [1, 1] }]]), monthFirst: '2026-12-08', monthLast: '2026-12-31', teachingWeekMondays: [...mondays] }))
    expect(g.cards[0].state).toBe('live')
  })
  it('a cut unit (0 weeks) is next', () => {
    const [g] = monthCards(input({ drawn: new Map([['p', { start: 1, weeks: [0, 1] }]]) }))
    expect(g.cards.find(c => c.unitId === 'u1')).toMatchObject({ state: 'next', N: 1 })
  })
  it('no pacing rows: no cards, all units not on the plan', () => {
    const [g] = monthCards(input({ rows: new Map(), drawn: new Map() }))
    expect(g.cards).toEqual([])
    expect(g.notOnPlan).toBe(2)
  })
  it('counts units not on the plan from the whole book, not the planned units classBooks keeps', () => {
    // A partly planned book: classBooks keeps only the two planned units, the book has ten.
    const [g] = monthCards(input({ books: [book([unit('x0'), unit('x1')])], rows: new Map([['p', [prow('x0', 1), prow('x1', 2)]]]), unitsInBook: (id: string) => id === 'b' ? 10 : 0 }))
    expect(g.cards).toHaveLength(2)
    expect(g.notOnPlan).toBe(8)
  })
  it('N is never below 1', () => {
    const [g] = monthCards(input({ drawn: new Map([['p', { start: 1, weeks: [0.5, 0.5] }]]), dpw: () => 1 }))
    expect(g.cards[0].N).toBe(1)
  })
})
