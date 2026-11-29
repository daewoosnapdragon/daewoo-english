import { describe, it, expect } from 'vitest'
import { defaultPlanningYear, followOnStarts, hasSections, insertInBookOrder, lineRoom, monthLabelCols, othersOnBook, parseParts, sectionRuns, sparseWeekCols, zoomWindow } from '../classPlan'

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
  it('lists other classes on the same book and year, by class then grade', () => {
    const me = pl('m', 'Snapdragon', 2)
    const all = [me, pl('x', 'Rose', 1), pl('y', 'Daisy', 3), pl('z', 'Daisy', 2), pl('w', 'Lily', 2, 'other'), pl('v', 'Iris', 2, 'b', '2026-2027')]
    expect(othersOnBook(all, me).map(x => x.id)).toEqual(['z', 'y', 'x'])
  })
  it('leaves out the same class in other grades (they are on the screen already)', () => {
    const me = pl('m', 'Snapdragon', 2)
    const all = [me, pl('s1', 'Snapdragon', 1), pl('s3', 'Snapdragon', 3), pl('d', 'Daisy', 2)]
    expect(othersOnBook(all, me).map(x => x.id)).toEqual(['d'])
  })
  it('stops at 6', () => {
    const me = pl('m', 'Snapdragon', 2)
    const all = [me, ...['A', 'B', 'C', 'D', 'E', 'F', 'G'].map(c => pl(c, c, 2))]
    expect(othersOnBook(all, me).map(x => x.id)).toEqual(['A', 'B', 'C', 'D', 'E', 'F'])
  })
})

describe('zoomWindow', () => {
  it('windows the year columns', () => {
    expect(zoomWindow('year', 20, 40)).toEqual({ c0: 0, c1: 40 })
    expect(zoomWindow('spring', 20, 40)).toEqual({ c0: 0, c1: 20 })
    expect(zoomWindow('fall', 20, 40)).toEqual({ c0: 20, c1: 40 })
  })
})

describe('sectionRuns', () => {
  it('runs consecutive units of one section together; units outside a section stand alone', () => {
    expect(sectionRuns(['Short Vowels', 'Short Vowels', 'Digraphs', 'other', 'other', 'Digraphs', 'Digraphs'])).toEqual([
      { key: 'Short Vowels', from: 0, to: 1 }, { key: 'Digraphs', from: 2, to: 2 }, { key: null, from: 3, to: 3 }, { key: null, from: 4, to: 4 }, { key: 'Digraphs', from: 5, to: 6 },
    ])
    expect(sectionRuns([])).toEqual([])
  })
  it('says a book has sections only when two units in a row share one', () => {
    expect(hasSections(['Short Vowels', 'Short Vowels'])).toBe(true)
    expect(hasSections(['other', 'other', 'other'])).toBe(false)
    expect(hasSections(['Week 1', 'Week 2', 'Week 3'])).toBe(false)
  })
})

describe('monthLabelCols', () => {
  const mondays = ['2027-03-01', '2027-03-08', '2027-03-15', '2027-03-22', '2027-03-29', '2027-04-05', '2027-04-12', '2027-08-30', '2027-09-06', '2027-09-13']
  it('names the first column and each new month', () => {
    expect(monthLabelCols(mondays, 0, mondays.length, 1)).toEqual([0, 5, 7, 8])
  })
  it('lets a new month take the place of a name within minGap columns before it (a year starting on Feb 28 reads Mar)', () => {
    const feb = ['2028-02-28', '2028-03-06', '2028-03-13', '2028-03-20', '2028-03-27', '2028-04-03']
    expect(monthLabelCols(feb, 0, feb.length, 3)).toEqual([1, 5])
  })
  it('always names the first week of fall, taking the place of spring\'s last name close before it', () => {
    // Spring ends with two July weeks (cols 4-5); fall starts on Aug 23 (col 6), and September starts two columns later.
    const seam = ['2027-06-07', '2027-06-14', '2027-06-21', '2027-06-28', '2027-07-05', '2027-07-12', '2027-08-23', '2027-08-30', '2027-09-06', '2027-09-13', '2027-09-20', '2027-09-27', '2027-10-04']
    expect(monthLabelCols(seam, 0, seam.length, 3, [6])).toEqual([0, 6, 12])
    // Even when fall starts in the month spring ended in, its first week is named.
    expect(monthLabelCols(['2027-07-05', '2027-07-12', '2027-07-19', '2027-07-26', '2027-07-26'], 0, 5, 3, [4])).toEqual([0, 4])
    // Without the gap every new month shows.
    expect(monthLabelCols(seam, 0, seam.length, 1, [6])).toEqual([0, 4, 6, 8, 12])
  })
  it('stays inside the window', () => {
    expect(monthLabelCols(mondays, 6, 9, 1)).toEqual([6, 7, 8])
  })
})

describe('sparseWeekCols', () => {
  it('keeps Week 1, 5, 9... of each term and no unnumbered week', () => {
    const weekNo = [1, 2, 3, 4, null, 5, 6, 7, 8, 9, 1, 2, 3, 4, 5]
    expect(sparseWeekCols(weekNo, 4)).toEqual([0, 5, 9, 10, 14])
    expect(sparseWeekCols(weekNo, 1)).toEqual([0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14])
  })
})

describe('lineRoom (the term end is a hard stop)', () => {
  it('a book alone: the weeks left before its term ends', () => expect(lineRoom([{ start: 0, end: 10, termEnd: 14 }], 0)).toBe(4))
  it('a gap before the next book absorbs growth first', () => {
    expect(lineRoom([{ start: 0, end: 10, termEnd: 20 }, { start: 13, end: 18, termEnd: 19 }], 0)).toBe(4)
  })
  it('a later tight book limits', () => {
    expect(lineRoom([{ start: 0, end: 10, termEnd: 20 }, { start: 10, end: 18, termEnd: 19 }], 0)).toBe(1)
  })
  it('cut books are skipped', () => {
    expect(lineRoom([{ start: 0, end: 10, termEnd: 20 }, { start: 10, end: 10, termEnd: 10, cut: true }, { start: 12, end: 15, termEnd: 16 }], 0)).toBe(3)
  })
  it('a book already past its term end: negative', () => {
    expect(lineRoom([{ start: 0, end: 16, termEnd: 14 }], 0)).toBe(-2)
    expect(lineRoom([{ start: 0, end: 10, termEnd: 20 }, { start: 10, end: 18, termEnd: 17 }], 0)).toBe(-1)
  })
  it('only books from this one on count', () => {
    expect(lineRoom([{ start: 0, end: 10, termEnd: 9 }, { start: 10, end: 12, termEnd: 20 }], 1)).toBe(8)
  })
})
