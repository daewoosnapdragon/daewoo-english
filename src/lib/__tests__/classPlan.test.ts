import { describe, it, expect } from 'vitest'
import { defaultPlanningYear, followOnStarts, insertInBookOrder, othersOnBook, parseParts, zoomWindow } from '../classPlan'

const sem = (academic_year: string, type: string, start_date: string | null) => ({ academic_year, type, start_date, end_date: start_date })
const yw = { spring: Array.from({ length: 20 }, (_, i) => ({ n: i + 1, monday: '', friday: '' })), fall: Array.from({ length: 20 }, (_, i) => ({ n: i + 1, monday: '', friday: '' })) }
const hc = { spring: 0, fall: 0 }

describe('defaultPlanningYear', () => {
  it('picks the newest year with a semester start date', () => {
    expect(defaultPlanningYear([sem('2026-2027', 'spring_mid', '2026-03-02'), sem('2027-2028', 'spring_mid', '2027-03-02'), sem('2028-2029', 'spring_mid', null)], '2026-2027')).toBe('2027-2028')
  })
  it('falls back to the active year when no year has dates', () => {
    expect(defaultPlanningYear([sem('2027-2028', 'spring_mid', null)], '2026-2027')).toBe('2026-2027')
    expect(defaultPlanningYear([], undefined)).toBe('')
  })
})

describe('followOnStarts', () => {
  it('starts the first book at its term and the next where it ends', () => {
    const m = followOnStarts([{ id: 'a', term: 'spring', created_at: '1', span: 6 }, { id: 'b', term: 'spring', created_at: '2', span: 10 }], yw, hc)
    expect(m.get('a')).toBe(0); expect(m.get('b')).toBe(6)
  })
  it('starts a fall book at fall unless an earlier book is still going', () => {
    expect(followOnStarts([{ id: 'a', term: 'spring', created_at: '1', span: 8 }, { id: 'f', term: 'fall', created_at: '0', span: 5 }], yw, hc).get('f')).toBe(20)
    expect(followOnStarts([{ id: 'y', term: 'year', created_at: '1', span: 25 }, { id: 'f', term: 'fall', created_at: '2', span: 5 }], yw, hc).get('f')).toBe(25)
  })
  it('treats a book with no units as 0 weeks and lets a pushed book run past the year', () => {
    const m = followOnStarts([{ id: 'e', term: 'spring', created_at: '1', span: 0 }, { id: 'a', term: 'spring', created_at: '2', span: 38 }, { id: 'b', term: 'spring', created_at: '3', span: 6 }], yw, hc)
    expect(m.get('a')).toBe(0); expect(m.get('b')).toBe(38)
  })
})

describe('insertInBookOrder', () => {
  const u = (id: string, sort_order: number) => ({ id, sort_order } as any)
  const book = [u('u1', 1), u('u2', 2), u('u3', 3), u('u4', 4), u('u5', 5), u('u6', 6), u('u7', 7)]
  it('puts a unit at its place in the book and renumbers', () => {
    const placed = [{ id: 'r1', unit_id: 'u1', sort_order: 1 }, { id: 'r4', unit_id: 'u4', sort_order: 4 }, { id: 'r7', unit_id: 'u7', sort_order: 9 }]
    expect(insertInBookOrder(placed, [book[4]], book)).toEqual([{ id: 'r1', unit_id: 'u1', sort_order: 1 }, { id: 'r4', unit_id: 'u4', sort_order: 2 }, { unit_id: 'u5', sort_order: 3 }, { id: 'r7', unit_id: 'u7', sort_order: 4 }])
  })
  it('ignores units already placed', () => {
    expect(insertInBookOrder([{ id: 'r1', unit_id: 'u1', sort_order: 1 }], [book[0]], book)).toEqual([{ id: 'r1', unit_id: 'u1', sort_order: 1 }])
  })
})

describe('parseParts', () => {
  it('takes one trimmed part per line, numbers repeats, caps at 60', () => {
    expect(parseParts(' Week 1 · Ch 1 Pack, 2 Watch \n\nWeek 2\nWeek 2')).toEqual(['Week 1 · Ch 1 Pack, 2 Watch', 'Week 2', 'Week 2 (2)'])
    expect(parseParts(Array.from({ length: 70 }, (_, i) => `P${i}`).join('\n'))).toHaveLength(60)
  })
})

describe('othersOnBook', () => {
  const pl = (id: string, english_class: string, grade: number, book_id = 'b', academic_year = '2027-2028') => ({ id, english_class, grade, book_id, academic_year, is_master: true } as any)
  it('lists other classes and grades on the same book and year, by class then grade, at most 6', () => {
    const me = pl('m', 'Snapdragon', 2)
    const all = [me, pl('x', 'Rose', 1), pl('y', 'Daisy', 3), pl('z', 'Daisy', 2), pl('w', 'Lily', 2, 'other'), pl('v', 'Iris', 2, 'b', '2026-2027')]
    expect(othersOnBook(all, me).map(x => x.id)).toEqual(['z', 'y', 'x'])
  })
})

describe('zoomWindow', () => {
  it('windows the year columns', () => {
    expect(zoomWindow('year', 20, 40)).toEqual({ c0: 0, c1: 40 })
    expect(zoomWindow('spring', 20, 40)).toEqual({ c0: 0, c1: 20 })
    expect(zoomWindow('fall', 20, 40)).toEqual({ c0: 20, c1: 40 })
  })
})
