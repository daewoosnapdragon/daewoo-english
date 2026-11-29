import { describe, it, expect, vi, beforeEach } from 'vitest'

const calls: { table: string; op: string; arg?: unknown }[] = []
const unitRow = { id: 'u-new', book_id: 'b-new', sort_order: 1, title: 'Space', default_weeks: 1 }

// A chainable stand-in: every method returns the chain, awaiting it resolves, .single() resolves too.
const chain = (table: string, op: string, arg?: unknown) => {
  calls.push({ table, op, arg })
  const result = { data: table === 'curriculum_units' && op === 'select' ? [unitRow] : null, error: null }
  const c: Record<string, unknown> = {}
  const self = () => c
  for (const m of ['eq', 'in', 'limit', 'select']) c[m] = self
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
vi.mock('@/lib/activity', () => ({ logActivity: () => {} }))
vi.mock('@/lib/curriculumRpc', () => ({ tryRpc: async () => ({ missing: true }), pacingPatchesJson: () => [] }))
vi.mock('@/lib/curriculumData', () => ({
  saveBook: vi.fn(async () => ({ id: 'b-new', error: null })),
  saveSeries: vi.fn(async () => ({ id: 's-new', error: null })),
  saveUnit: vi.fn(async () => ({ id: 'u2', error: null })),
  saveObjective: vi.fn(async () => null),
}))

import { addOwnUnit, rememberLine, MY_UNITS } from '@/lib/curriculumPlacementsData'
import { saveBook, saveUnit, saveObjective } from '@/lib/curriculumData'

const at = { english_class: 'Daisy', grade: 2, academic_year: '2026', monthFirst: '2026-11-01' }
const sem = (type: string, s: string, e: string) => ({ academic_year: '2026', type, start_date: s, end_date: e })
const base = { placements: [], books: [], series: [], pacing: [], units: [], semesters: [] as ReturnType<typeof sem>[] }
const insertsTo = (t: string) => calls.filter(c => c.table === t && c.op === 'insert')

beforeEach(() => { calls.length = 0; vi.clearAllMocks() })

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
