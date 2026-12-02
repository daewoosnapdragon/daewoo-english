import { describe, it, expect } from 'vitest'
import { reviewReason } from '@/lib/reviewReason'

describe('reviewReason', () => {
  it('reads the reason after the flag, keeping colons inside it', () => {
    expect(reviewReason('Allergic to peanuts\n⚠️ Needs review (Dec 2026): Fall 2025 scores: check them\nMore')).toBe('Fall 2025 scores: check them')
  })
  it('is empty without a flag line', () => {
    expect(reviewReason('Allergic to peanuts')).toBe('')
    expect(reviewReason(null)).toBe('')
  })
})
