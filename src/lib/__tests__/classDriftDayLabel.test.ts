import { describe, it, expect } from 'vitest'
import { dayLabel } from '../classDrift'

process.env.TZ = 'Asia/Seoul'

describe('dayLabel', () => {
  it('reads a date-only string as that day', () => {
    expect(dayLabel('2026-12-14', false)).toBe('14 Dec')
    expect(dayLabel('2026-12-14', true)).toBe('12월 14일')
  })
  it('reads a timestamp in local time', () => {
    const d = new Date('2026-11-28T23:30:00Z')
    expect(dayLabel('2026-11-28T23:30:00Z', true)).toBe(`${d.getMonth() + 1}월 ${d.getDate()}일`)
    if (d.getTimezoneOffset() === -540) expect(dayLabel('2026-11-28T23:30:00Z', false)).toBe('29 Nov')
  })
})
