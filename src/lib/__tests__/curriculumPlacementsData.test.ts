import { describe, it, expect, vi, beforeEach } from 'vitest'

const calls: { table: string; op: string; arg?: unknown; eq?: [string, unknown][] }[] = []
const unitRow = { id: 'u-new', book_id: 'b-new', sort_order: 1, title: 'Space', default_weeks: 1 }
// What a select on curriculum_units finds, and a table+op that fails ("curriculum_units|delete"); reset before each test.
const db: { units: unknown[]; fail: string | null } = { units: [unitRow], fail: null }

// A chainable stand-in: every method returns the chain, awaiting it resolves, .single() resolves too.
const chain = (table: string, op: string, arg?: unknown) => {
  const call: (typeof calls)[number] = { table, op, arg, eq: [] }
  calls.push(call)
  const result = { data: table === 'curriculum_units' && op === 'select' ? db.units : null, error: db.fail === `${table}|${op}` ? { message: 'nope' } : null }
  const c: Record<string, unknown> = {}
  const self = () => c
  for (const m of ['in', 'limit', 'select']) c[m] = self
  c.eq = (col: string, v: unknown) => { call.eq!.push([col, v]); return c }
  c.single = () => Promise.resolve({ data: { id: 'p-new' }, error: null })
  c.then = (res: (v: unknown) => unknown) => Promise.resolve(result).then(res)
  return c
}
vi.mock('@/lib/supabase', () => ({
  supabase: { from: (t: string) => ({
    select: (a: unknown) => chain(t, 'select', a), insert: (a: unknown) => chain(t, 'insert', a),
    update: (a: unknown) => chain(t, 'update', a), delete: () => chain(t, 'delete'),
  }) },
}))
vi.mock('@/lib/activity', () => ({ logActivity: vi.fn() }))
vi.mock('@/lib/curriculumRpc', () => ({ tryRpc: async () => ({ missing: true }), pacingPatchesJson: () => [] }))
vi.mock('@/lib/curriculumData', () => ({
  saveBook: vi.fn(async () => ({ id: 'b-new', error: null })),
  saveSeries: vi.fn(async () => ({ id: 's-new', error: null })),
  saveUnit: vi.fn(async () => ({ id: 'u2', error: null })),
  saveObjective: vi.fn(async () => null),
}))

import { addOwnUnit, deleteOwnUnit, rememberLine, takeBookOff, MY_UNITS } from '@/lib/curriculumPlacementsData'
import { saveBook, saveUnit, saveObjective } from '@/lib/curriculumData'
import { logActivity } from '@/lib/activity'

const at = { english_class: 'Daisy', grade: 2, academic_year: '2026', monthFirst: '2026-11-01' }
const sem = (type: string, s: string, e: string) => ({ academic_year: '2026', type, start_date: s, end_date: e })
const base = { placements: [], books: [], series: [], pacing: [], units: [], semesters: [] as ReturnType<typeof sem>[] }
const insertsTo = (t: string) => calls.filter(c => c.table === t && c.op === 'insert')

beforeEach(() => { calls.length = 0; db.units = [unitRow]; db.fail = null; vi.clearAllMocks() })

describe('addOwnUnit', () => {
  it('first unit: makes the My units book with term year (it follows the class all year), sets weeks, adds the pacing row', async () => {
    const r = await addOwnUnit({ name: 'Space', weeks: 3, lines: ['Students will name planets.'] }, at, 't1', { ...base, semesters: [sem('fall', '2026-09-01', '2026-12-20'), sem('spring', '2027-01-05', '2027-06-30')] })
    expect(r).toEqual({ unitId: 'u-new', placementId: 'p-new', error: null })
    expect(saveBook).toHaveBeenCalledTimes(1)
    expect((saveBook as any).mock.calls[0][1].title).toBe(MY_UNITS)
    expect((insertsTo('curriculum_placements')[0].arg as any).term).toBe('year')
    expect(insertsTo('curriculum_placements')[0].arg).not.toHaveProperty('monthFirst')
    expect(calls.find(c => c.table === 'curriculum_units' && c.op === 'update')?.arg).toMatchObject({ default_weeks: 3 })
    expect(insertsTo('curriculum_pacing')[0].arg).toMatchObject({ placement_id: 'p-new', unit_id: 'u-new', sort_order: 1, weeks: 3 })
    expect(saveObjective).toHaveBeenCalledWith(null, 'u-new', 'Students will name planets.', 0, expect.any(String))
  })

  it('takes only the first line of a pasted name', async () => {
    await addOwnUnit({ name: ' Space \nextra', weeks: 1, lines: [] }, at, 't1', base)
    expect((insertsTo('curriculum_units')[0].arg as any)[0].title).toBe('Space')
  })

  it('uses term year when neither half has dates', async () => {
    await addOwnUnit({ name: 'Space', weeks: 1, lines: [] }, at, 't1', base)
    expect((insertsTo('curriculum_placements')[0].arg as any).term).toBe('year')
  })

  it('second unit: saveUnit and addPacing on the existing book, no new book', async () => {
    const placements = [{ id: 'p1', book_id: 'b1', english_class: 'Daisy', grade: 2, academic_year: '2026', term: 'fall', is_master: true }] as any
    const books = [{ id: 'b1', title: MY_UNITS }] as any
    const units = [{ id: 'u1', book_id: 'b1', sort_order: 1 }] as any
    const pacing = [{ id: 'r1', placement_id: 'p1', unit_id: 'u1', sort_order: 4, weeks: 1, owner: 'master' }] as any
    const r = await addOwnUnit({ name: 'Ocean', weeks: 2, lines: ['one', 'two'] }, at, 't1', { ...base, placements, books, units, pacing })
    expect(r).toEqual({ unitId: 'u2', placementId: 'p1', error: null })
    expect(saveBook).not.toHaveBeenCalled()
    expect((saveUnit as any).mock.calls[0][1]).toBe('b1')
    expect((saveUnit as any).mock.calls[0][2]).toMatchObject({ title: 'Ocean', default_weeks: 2 })
    expect((saveUnit as any).mock.calls[0][3].after).toBe(1)
    expect(insertsTo('curriculum_pacing')[0].arg).toMatchObject({ placement_id: 'p1', unit_id: 'u2', sort_order: 5, weeks: 2 })
    expect(saveObjective).toHaveBeenCalledTimes(2)
  })

  it('logs to the page it was called from: Lesson Plans by default, Class plans when it passes its path', async () => {
    const placements = [{ id: 'p1', book_id: 'b1', english_class: 'Daisy', grade: 2, academic_year: '2026', is_master: true }] as any
    const planner = { ...base, placements, books: [{ id: 'b1', title: MY_UNITS }] as any }
    await addOwnUnit({ name: 'Ocean', weeks: 1, lines: [] }, at, 't1', planner)
    expect((logActivity as any).mock.calls.map((c: any[]) => c[2].path)).toEqual(['/lesson-plans', '/lesson-plans'])
    ;(logActivity as any).mockClear()
    await addOwnUnit({ name: 'Ocean', weeks: 1, lines: [] }, at, 't1', planner, '/curriculum')
    expect((logActivity as any).mock.calls.map((c: any[]) => c[2].path)).toEqual(['/curriculum', '/curriculum'])
  })

  it('returns a unit error and ignores objective failures', async () => {
    ;(saveUnit as any).mockResolvedValueOnce({ id: null, error: 'boom' })
    const placements = [{ id: 'p1', book_id: 'b1', english_class: 'Daisy', grade: 2, academic_year: '2026', is_master: true }] as any
    const r = await addOwnUnit({ name: 'X', weeks: 1, lines: [] }, at, 't1', { ...base, placements, books: [{ id: 'b1', title: MY_UNITS }] as any })
    expect(r.error).toBe('boom')
    ;(saveObjective as any).mockRejectedValueOnce(new Error('no'))
    const ok = await addOwnUnit({ name: 'X', weeks: 1, lines: ['a'] }, at, 't1', { ...base, placements, books: [{ id: 'b1', title: MY_UNITS }] as any })
    expect(ok.error).toBeNull()
  })
})

describe('rememberLine', () => {
  it('skips an equal existing line, ignoring case, spacing and "Students will"', async () => {
    await rememberLine('u', '  Name   the PLANETS ', [{ text: 'name the planets' }], 'L')
    await rememberLine('u', 'Students will name the planets.', [{ text: 'Name the planets' }], 'L')
    expect(saveObjective).not.toHaveBeenCalled()
  })
  it('saves a new line after the existing ones, and swallows a failing save', async () => {
    await rememberLine('u', 'Count to ten', [{ text: 'a' }, { text: 'b' }], 'L')
    expect(saveObjective).toHaveBeenCalledWith(null, 'u', 'Count to ten', 2, 'L')
    ;(saveObjective as any).mockRejectedValueOnce(new Error('x'))
    await expect(rememberLine('u', 'new', [], 'L')).resolves.toBeUndefined()
  })
  it('a unit showing its lessons\' lines saves those first, in order, then the new one', async () => {
    await rememberLine('u', 'Count to ten', [{ text: 'retell the story' }, { text: 'name the setting' }], 'L', true)
    expect((saveObjective as any).mock.calls).toEqual([[null, 'u', 'retell the story', 0, 'L'], [null, 'u', 'name the setting', 1, 'L'], [null, 'u', 'Count to ten', 2, 'L']])
  })
  it('a line already among the lessons\' lines saves nothing', async () => {
    await rememberLine('u', 'Retell the story.', [{ text: 'retell the story' }], 'L', true)
    expect(saveObjective).not.toHaveBeenCalled()
  })
})

describe('deleteOwnUnit', () => {
  const placements = [{ id: 'p1', book_id: 'b1', english_class: 'Daisy', grade: 2, academic_year: '2026', term: 'year', is_master: true }] as any
  const books = [{ id: 'b1', title: MY_UNITS }, { id: 'b2', title: 'Wonders 2' }] as any
  const units = [{ id: 'u1', book_id: 'b1', sort_order: 1 }, { id: 'u2', book_id: 'b1', sort_order: 2 }, { id: 'w1', book_id: 'b2', sort_order: 1 }] as any
  const pacing = [{ id: 'r1', placement_id: 'p1', unit_id: 'u1', sort_order: 1, weeks: 1, owner: 'master' }] as any
  const planner = { placements, books, units, pacing }
  const deletes = () => calls.filter(c => c.op === 'delete').map(c => `${c.table}:${c.eq!.map(e => e.join('=')).join(',')}`)

  it('takes off the unit\'s plan rows, then the unit; the book stays while it has other units', async () => {
    db.units = [{ id: 'u2' }]
    expect(await deleteOwnUnit('u1', 'p1', planner, 'Debate · Daisy G2')).toBeNull()
    expect(deletes()).toEqual(['curriculum_pacing:unit_id=u1', 'curriculum_units:id=u1'])
    expect(logActivity).toHaveBeenCalledWith('deleted', 'Own unit: Debate · Daisy G2', { path: '/curriculum' })
  })

  it('the last unit: its placement and the book go too', async () => {
    db.units = []
    expect(await deleteOwnUnit('u1', 'p1', planner, 'Debate')).toBeNull()
    expect(deletes()).toEqual(['curriculum_pacing:unit_id=u1', 'curriculum_units:id=u1', 'curriculum_placements:id=p1', 'curriculum_books:id=b1'])
  })

  it('never touches lesson plans already written', async () => {
    db.units = []
    await deleteOwnUnit('u1', 'p1', planner, 'Debate')
    expect(calls.some(c => c.table === 'parent_calendar')).toBe(false)
  })

  it('refuses a unit of a publisher\'s book, and a unit it cannot find, writing nothing', async () => {
    expect(await deleteOwnUnit('w1', 'p1', planner, 'Unit 1')).toMatch(/own units/)
    expect(await deleteOwnUnit('gone', 'p1', planner, 'Gone')).toMatch(/Reload/)
    expect(calls).toEqual([])
    expect(logActivity).not.toHaveBeenCalled()
  })

  it('a failed delete comes back as its message and stops there', async () => {
    db.fail = 'curriculum_units|delete'
    expect(await deleteOwnUnit('u1', 'p1', planner, 'Debate')).toBe('nope')
    expect(deletes()).toEqual(['curriculum_pacing:unit_id=u1', 'curriculum_units:id=u1'])
    expect(logActivity).not.toHaveBeenCalled()
  })
})

describe('takeBookOff', () => {
  const series = [{ id: 's-pub', name: 'Into Reading' }, { id: 's-own', name: 'Other' }] as any
  const books = [{ id: 'b-pub', series_id: 's-pub', title: 'Into Reading 2' }, { id: 'b-own', series_id: 's-own', title: MY_UNITS }] as any
  const pl = (book_id: string) => ({ id: 'p1', book_id, english_class: 'Daisy', grade: 2, academic_year: '2026', term: 'year', is_master: true }) as any
  const deletes = () => calls.filter(c => c.op === 'delete').map(c => `${c.table}:${c.eq!.map(e => e.join('=')).join(',')}`)

  it("a publisher's book: only the class's placement goes (its plan rows go with it); the book stays", async () => {
    expect(await takeBookOff(pl('b-pub'), { books, series }, 'Into Reading 2 · Daisy G2')).toBeNull()
    expect(deletes()).toEqual(['curriculum_placements:id=p1'])
    expect(logActivity).toHaveBeenCalledWith('deleted', 'Placement: Into Reading 2 · Daisy G2', { path: '/curriculum' })
  })

  it('a book the teachers made, used by no other class: the book goes too', async () => {
    expect(await takeBookOff(pl('b-own'), { books, series }, 'My units')).toBeNull()
    expect(deletes()).toEqual(['curriculum_placements:id=p1', 'curriculum_books:id=b-own'])
  })

  it('never touches lesson plans already written', async () => {
    await takeBookOff(pl('b-own'), { books, series }, 'My units')
    expect(calls.some(c => c.table === 'parent_calendar')).toBe(false)
  })

  it('a failed take-off comes back as its message and deletes nothing else', async () => {
    db.fail = 'curriculum_placements|delete'
    expect(await takeBookOff(pl('b-own'), { books, series }, 'My units')).toBe('nope')
    expect(deletes()).toEqual(['curriculum_placements:id=p1'])
    expect(logActivity).not.toHaveBeenCalled()
  })
})
