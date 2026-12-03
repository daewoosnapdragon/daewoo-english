import { describe, it, expect, vi } from 'vitest'
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
import { versionsToShow, versionWhen, isMissingTable, type CommentVersion } from '@/lib/commentHistory'

const v = (id: string, text: string, replaced_at: string): CommentVersion => ({
  id, text, is_skipped: false, written_by: null, written_at: null, replaced_by: null, replaced_at, change: 'edited',
})

describe('versionsToShow', () => {
  it('lists newest first', () => {
    const out = versionsToShow([v('a', 'First', '2026-12-01T00:00:00Z'), v('b', 'Second', '2026-12-03T00:00:00Z')], 'Now')
    expect(out.map(x => x.id)).toEqual(['b', 'a'])
  })
  it('leaves out empty text and the text already in the box', () => {
    const out = versionsToShow([v('a', '  ', '2026-12-01T00:00:00Z'), v('b', 'Same as now ', '2026-12-02T00:00:00Z'), v('c', 'Older', '2026-11-01T00:00:00Z')], 'Same as now')
    expect(out.map(x => x.id)).toEqual(['c'])
  })
  it('shows each text once, the newest copy', () => {
    const out = versionsToShow([v('a', 'Repeat', '2026-11-01T00:00:00Z'), v('b', 'Repeat', '2026-12-01T00:00:00Z'), v('c', 'Other', '2026-11-15T00:00:00Z')], '')
    expect(out.map(x => x.id)).toEqual(['b', 'c'])
  })
})

describe('versionWhen', () => {
  it('gives day, month and time, and the year only when it differs', () => {
    const now = new Date('2026-12-03T12:00:00')
    expect(versionWhen('2026-12-03T10:22:00', now)).toMatch(/3 Dec.*10:22/)
    expect(versionWhen('2025-06-04T09:05:00', now)).toMatch(/2025/)
    expect(versionWhen(null, now)).toBe('')
    expect(versionWhen('nonsense', now)).toBe('')
  })
})

describe('isMissingTable', () => {
  it('spots the table not being there yet', () => {
    expect(isMissingTable({ code: '42P01' })).toBe(true)
    expect(isMissingTable({ code: 'PGRST205', message: "Could not find the table 'public.comment_history'" })).toBe(true)
    expect(isMissingTable({ code: '23505', message: 'duplicate key' })).toBe(false)
  })
})
