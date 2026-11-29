import { describe, it, expect } from 'vitest'
import { pacingRestorePlan, restoreIsEmpty, type PacingRowLike } from '../pacingUndo'
import { lineRoom, lineStop } from '../classPlan'

const row = (id: string, unit: string, sort: number, weeks: number, review = 0, pl = 'p1'): PacingRowLike => ({ id, placement_id: pl, unit_id: unit, sort_order: sort, weeks, review_weeks: review })

describe('pacingRestorePlan (Undo on the Class plans)', () => {
  const before = [row('a', 'u1', 1, 2), row('b', 'u2', 2, 2, 1), row('c', 'u3', 3, 1.5)]
  const snap = (touched: { patched?: string[]; deleted?: string[]; inserted?: string[] }, rows = before, placementIds = ['p1']) => ({ rows, placementIds, ...touched })

  it('a drag: sets the old weeks back on the rows it changed, nothing else', () => {
    const now = [row('a', 'u1', 1, 3), row('b', 'u2', 2, 2, 1), row('c', 'u3', 3, 0.5)]
    const plan = pacingRestorePlan(snap({ patched: ['a', 'c'] }), now)
    expect(plan.remove).toEqual([]); expect(plan.insert).toEqual([])
    expect(plan.patch).toEqual([{ id: 'a', weeks: 2, review_weeks: 0, sort_order: 1 }, { id: 'c', weeks: 1.5, review_weeks: 0, sort_order: 3 }])
  })

  it('a review change: sets the old review back', () => {
    const now = [row('a', 'u1', 1, 2, 2), row('b', 'u2', 2, 2, 0), row('c', 'u3', 3, 1.5)]
    const plan = pacingRestorePlan(snap({ patched: ['a', 'b'] }), now)
    expect(plan.patch.map(x => [x.id, x.review_weeks])).toEqual([['a', 0], ['b', 1]])
  })

  it('another teacher’s edit to a row this change did not write survives Undo', () => {
    // This drag changed a; meanwhile someone else set c to 4 weeks and b's review to 0.
    const now = [row('a', 'u1', 1, 3), row('b', 'u2', 2, 2, 0), row('c', 'u3', 3, 4)]
    const plan = pacingRestorePlan(snap({ patched: ['a'] }), now)
    expect(plan.patch).toEqual([{ id: 'a', weeks: 2, review_weeks: 0, sort_order: 1 }])
    expect(plan.insert).toEqual([]); expect(plan.remove).toEqual([])
  })

  it('units taken off: put back with their id, order, weeks and review', () => {
    const now = [row('a', 'u1', 1, 2)]
    const plan = pacingRestorePlan(snap({ deleted: ['b', 'c'] }), now)
    expect(plan.insert).toEqual([before[1], before[2]])
    expect(plan.patch).toEqual([]); expect(plan.remove).toEqual([])
  })

  it('a row someone else took off stays off', () => {
    // This change took b off; someone else took c off meanwhile.
    const now = [row('a', 'u1', 1, 2)]
    const plan = pacingRestorePlan(snap({ deleted: ['b'] }), now)
    expect(plan.insert).toEqual([before[1]])
  })

  it('the sidebar Save: takes off only the rows it added, and puts back renumbered orders', () => {
    // u9 added by this Save between u1 and u2 (b renumbered), u7 added by someone else meanwhile, u3 taken off.
    const now = [row('a', 'u1', 1, 2), row('n', 'u9', 2, 2), row('b', 'u2', 3, 2, 1), row('x', 'u7', 4, 1)]
    const plan = pacingRestorePlan(snap({ deleted: ['c'], patched: ['b'], inserted: ['n'] }), now)
    expect(plan.remove).toEqual(['n'])
    expect(plan.insert).toEqual([before[2]])
    expect(plan.patch).toEqual([{ id: 'b', weeks: 2, review_weeks: 1, sort_order: 2 }])
  })

  it('another placement’s row for the same unit survives (the book’s other half)', () => {
    // This Save added u9 to p1 (row n); the fall half p2 has its own u9 row, added by someone else.
    const now = [...before, row('n', 'u9', 4, 2), row('f', 'u9', 1, 2, 0, 'p2')]
    const plan = pacingRestorePlan(snap({ inserted: ['n'] }, before, ['p1', 'p2']), now)
    expect(plan.remove).toEqual(['n'])
    expect(plan.insert).toEqual([]); expect(plan.patch).toEqual([])
  })

  it('a unit taken off and added again since (a new row) is not put back twice', () => {
    const now = [row('a', 'u1', 1, 2), row('b', 'u2', 2, 2, 1), row('z', 'u3', 3, 2)]
    const plan = pacingRestorePlan(snap({ deleted: ['c'] }), now)
    expect(plan.insert).toEqual([])
  })

  it('only the snapshot’s books are touched', () => {
    const now = [...before, row('o', 'u1', 1, 5, 0, 'p2')]
    const plan = pacingRestorePlan(snap({ inserted: ['o'] }), now)
    expect(restoreIsEmpty(plan)).toBe(true)
  })

  it('nothing changed: nothing to do', () => {
    expect(restoreIsEmpty(pacingRestorePlan(snap({ patched: ['a', 'b', 'c'] }), before.map(r => ({ ...r }))))).toBe(true)
  })

  it('nothing recorded as written: nothing to do, whatever differs', () => {
    expect(restoreIsEmpty(pacingRestorePlan(snap({}), [row('a', 'u1', 1, 9)]))).toBe(true)
  })
})

describe('lineStop (which term end holds a drag)', () => {
  it('a book alone stops at its own term end', () => expect(lineStop([{ start: 0, end: 10, termEnd: 14 }], 0)).toEqual({ room: 4, by: 0 }))
  it('a later tight book is the stop', () => {
    expect(lineStop([{ start: 0, end: 10, termEnd: 20 }, { start: 10, end: 18, termEnd: 19 }], 0)).toEqual({ room: 1, by: 1 })
  })
  it('a gap before the next book: still this book’s term when it is tighter', () => {
    expect(lineStop([{ start: 0, end: 10, termEnd: 12 }, { start: 13, end: 18, termEnd: 30 }], 0)).toEqual({ room: 2, by: 0 })
  })
  it('agrees with lineRoom', () => {
    const books = [{ start: 0, end: 10, termEnd: 20 }, { start: 10, end: 10, termEnd: 10, cut: true }, { start: 12, end: 15, termEnd: 16 }]
    expect(lineStop(books, 0).room).toBe(lineRoom(books, 0))
    expect(lineStop(books, 0).by).toBe(2)
  })
  it('no such book', () => expect(lineStop([], 0)).toEqual({ room: Infinity, by: -1 }))
})
