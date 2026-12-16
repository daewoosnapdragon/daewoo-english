import { describe, it, expect } from 'vitest'
import { WHATS_NEW } from '@/content/whats-new'

describe('what\'s new: report card spacing', () => {
  it('does not claim every other text size is unchanged', () => {
    const e = WHATS_NEW.find(x => x.id === 'report-card-roomier-comment')!
    expect(e).toBeTruthy()
    expect(e.body).not.toContain('the other text keeps its size')
    expect(e.body.toLowerCase()).toContain('labels and names keep their size')
  })
})
