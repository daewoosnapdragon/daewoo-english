import { describe, it, expect } from 'vitest'
import { dayOffMessage, monthCards, touchesMonth } from '../monthPanel'
import type { ClassBook, BookUnit } from '../planLinks'
import type { CurriculumPacing } from '../curriculumPacing'

const mondays = ['2026-11-23', '2026-11-30', '2026-12-07']
const unit = (id: string, objectives = [] as BookUnit['objectives']): BookUnit => ({ id, name: 'Name ' + id, badge: 'Unit ' + id, summary: '', ccss: [], lessons: [], files: [], objectives, bankFromLessons: false })
const book = (units: BookUnit[]): ClassBook => ({ placement_id: 'p', book_id: 'b', label: 'Reading', level: '', name: 'Book', color: '#000', units })
const prow = (unit_id: string, sort_order: number, weeks = 1): CurriculumPacing => ({ id: unit_id, placement_id: 'p', unit_id, sort_order, weeks, owner: 'master', created_at: '', updated_at: '' })
const ld = (date: string, unit_id: string, placement_id: string | null = null) => ({ date, unit_id, lesson_id: null, placement_id })
const input = (over: any = {}) => ({
  books: [book([unit('u1'), unit('u2')])],
  drawn: new Map([['p', { start: 1, weeks: [1, 1] }]]),
  rows: new Map([['p', [prow('u1', 1), prow('u2', 2)]]]),
  teachingWeekMondays: mondays, linked: [], monthFirst: '2026-12-01', monthLast: '2026-12-31', unitsInBook: () => 2, ...over,
})

describe('touchesMonth', () => {
  it('a week with December days touches December', () => expect(touchesMonth({ start: 1, weeks: 1 }, mondays, '2026-12-01', '2026-12-31')).toBe(true))
  it('the week before does not', () => expect(touchesMonth({ start: 0, weeks: 1 }, mondays, '2026-12-01', '2026-12-31')).toBe(false))
  it('fractions round out to whole weeks', () => expect(touchesMonth({ start: 2.5, weeks: 0.5 }, mondays, '2026-12-01', '2026-12-31')).toBe(true))
  it('weeks past the list do not touch', () => expect(touchesMonth({ start: 3, weeks: 1 }, mondays, '2026-12-01', '2026-12-31')).toBe(false))
})

describe('monthCards', () => {
  it('lists live units in plan order, unused ones with n 0', () => {
    const [g] = monthCards(input())
    expect(g.cards.map(c => [c.unitId, c.state, c.n])).toEqual([['u1', 'live', 0], ['u2', 'live', 0]])
    expect(g.cards[0]).toMatchObject({ placementId: 'p', badge: 'Unit u1', name: 'Name u1' })
    expect(g.cards[0]).not.toHaveProperty('N')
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
  it('a later unit with a planned day places the earlier one, listed last', () => {
    const g = monthCards(input({ linked: [ld('2026-11-02', 'u1'), ld('2026-12-02', 'u2')] }))[0]
    expect(g.cards.map(c => [c.unitId, c.state])).toEqual([['u2', 'live'], ['u1', 'placed']])
  })
  it('the last unit with days and nothing after it is not placed', () => {
    const g = monthCards(input({ linked: [ld('2026-12-02', 'u2')] }))[0]
    expect(g.cards.map(c => [c.unitId, c.state, c.n])).toEqual([['u2', 'live', 1], ['u1', 'placed', 0]])
  })
  it('days on the earlier unit alone do not place it', () => {
    const g = monthCards(input({ linked: ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06'].map(d => ld(d, 'u1')) }))[0]
    expect(g.cards.map(c => [c.unitId, c.state, c.n])).toEqual([['u1', 'live', 5], ['u2', 'live', 0]])
  })
  it('counts distinct days and respects placement_id', () => {
    const linked = [ld('2026-11-02', 'u1'), ld('2026-11-02', 'u1', 'p'), ld('2026-11-03', 'u1', 'other')]
    expect(monthCards(input({ linked }))[0].cards[0].n).toBe(1)
  })
  it('a unit whose span ended before the month and is not placed is live', () => {
    const [g] = monthCards(input({ drawn: new Map([['p', { start: 0, weeks: [1, 1] }]]), monthFirst: '2026-12-08', monthLast: '2026-12-31', teachingWeekMondays: [...mondays] }))
    expect(g.cards[0].state).toBe('live')
  })
  it('a unit with days whose span is past stays live while nothing follows it', () => {
    const [g] = monthCards(input({ drawn: new Map([['p', { start: 0, weeks: [1, 1] }]]), monthFirst: '2026-12-08', monthLast: '2026-12-31', linked: [ld('2026-11-24', 'u1')] }))
    expect(g.cards.find(c => c.unitId === 'u1')).toMatchObject({ state: 'live', n: 1 })
  })
  it('a cut unit (0 weeks) is next', () => {
    const [g] = monthCards(input({ drawn: new Map([['p', { start: 1, weeks: [0, 1] }]]) }))
    expect(g.cards.find(c => c.unitId === 'u1')).toMatchObject({ state: 'next' })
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
})

describe('dayOffMessage', () => {
  it('names the calendar day off when there is one', () => expect(dayOffMessage(3, { offTitle: 'Chuseok', noClassWeekday: 'Wednesday' })).toBe('Chuseok: no Grade 3 class that day'))
  it('says the weekday when the grade has no class that day', () => expect(dayOffMessage(3, { noClassWeekday: 'Wednesday' })).toBe('No Grade 3 class on Wednesdays'))
  it('falls back to a plain off', () => expect(dayOffMessage('5', { offTitle: '  ' })).toBe('That day is off for Grade 5'))
})
