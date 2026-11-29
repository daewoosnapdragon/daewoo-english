import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({ result: { data: null as unknown, error: null as unknown }, calls: [] as string[] }))
vi.mock('@/lib/activity', () => ({ logActivity: () => {} }))
vi.mock('@/lib/supabase', () => {
  const chain: Record<string, unknown> = {}
  const rec = (name: string) => (...args: unknown[]) => { state.calls.push(`${name}(${JSON.stringify(args)})`); return chain }
  for (const n of ['select', 'in', 'upsert', 'delete', 'eq']) chain[n] = rec(n)
  chain.then = (res: (v: unknown) => unknown) => res(state.result)
  return { supabase: { from: (t: string) => { state.calls.push(`from(${t})`); return chain } } }
})

import { fetchTaps, setTap, clearTap } from '@/lib/classDriftData'

beforeEach(() => { state.calls = []; state.result = { data: [], error: null } })

describe('classDriftData', () => {
  it('fetchTaps with no placements makes no request', async () => {
    expect(await fetchTaps([])).toEqual({ data: [], missing: false, error: null })
    expect(state.calls).toEqual([])
  })
  it('fetchTaps selects the tap columns for the placements', async () => {
    await fetchTaps(['p1'])
    expect(state.calls[1]).toBe('select(["placement_id, unit_id, week_monday, set_by_name, set_at"])')
    expect(state.calls[2]).toBe('in(["placement_id",["p1"]])')
  })
  it('fetchTaps reports a missing table', async () => {
    state.result = { data: null, error: { code: 'PGRST205', message: 'x' } }
    expect(await fetchTaps(['p1'])).toEqual({ data: [], missing: true, error: null })
  })
  it('setTap returns the missing-table message', async () => {
    state.result = { data: null, error: { code: '42P01', message: 'x' } }
    expect(await setTap('p', 'u', '2026-12-14', { id: 't', name: 'Kyla' }, 'Daisy')).toMatch(/migration-curriculum-class-anchors\.sql/)
  })
  it('setTap upserts on placement_id and returns null on success', async () => {
    expect(await setTap('p', 'u', '2026-12-14', { id: 't', name: 'Kyla' }, 'Daisy')).toBeNull()
    expect(state.calls.some(c => c.startsWith('upsert(') && c.includes('"onConflict":"placement_id"'))).toBe(true)
  })
  it('clearTap deletes by placement_id and returns the error message', async () => {
    state.result = { data: null, error: { message: 'boom' } }
    expect(await clearTap('p', 'Daisy')).toBe('boom')
    expect(state.calls).toContain('eq(["placement_id","p"])')
  })
})
