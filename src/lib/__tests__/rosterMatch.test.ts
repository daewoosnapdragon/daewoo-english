import { describe, it, expect } from 'vitest'
import { matchRoster, type RosterFileRow, type RosterDbStudent } from '@/lib/rosterMatch'

const db = (id: string, over: Partial<RosterDbStudent> = {}): RosterDbStudent => ({
  id, korean_name: '박서준', grade: 1, korean_class: '대', class_number: 1, is_active: true, ...over,
})
const file = (over: Partial<RosterFileRow> = {}): RosterFileRow => ({
  korean_name: '박서준', grade: 1, korean_class: '대', class_number: 1, ...over,
})
const summary = (r: ReturnType<typeof matchRoster>) => r.rows.map(x => `${x.status}:${x.existing?.id ?? (x.candidates || []).map(c => c.id).join('|')}`)

describe('matchRoster', () => {
  it('matches a unique name to its record', () => {
    const r = matchRoster([file({ korean_name: '김아린', grade: 2, class_number: 4 })], [db('a', { korean_name: '김아린', grade: 2, class_number: 4 })])
    expect(summary(r)).toEqual(['match:a'])
  })

  it('carries a single student up a grade at the new year', () => {
    const r = matchRoster([file({ korean_name: '김아린', grade: 2, class_number: 9 })], [db('a', { korean_name: '김아린', grade: 1, class_number: 4 })])
    expect(r.rows[0].status).toBe('changed')
    expect(r.rows[0].existing?.id).toBe('a')
    expect(r.rows[0].changes).toContain('Grade 1→2')
  })

  it('never hands a grade-2 Park Seo Joon\'s record to a new grade-1 Park Seo Joon, whatever the file order', () => {
    const students = [db('g2', { grade: 2, korean_class: '솔', class_number: 7 })]
    const g1 = file({ grade: 1, korean_class: '대', class_number: 5 })
    const g2 = file({ grade: 2, korean_class: '솔', class_number: 7 })
    for (const order of [[g1, g2], [g2, g1]]) {
      const r = matchRoster(order, students)
      const byGrade = Object.fromEntries(r.rows.map(x => [x.parsed.grade, x]))
      expect(byGrade[2].existing?.id).toBe('g2')
      expect(byGrade[1].status).toBe('new')
    }
  })

  it('keeps both same-named students on their own records when both are already in the app', () => {
    const students = [db('g1', { grade: 1, korean_class: '대', class_number: 5 }), db('g2', { grade: 2, korean_class: '솔', class_number: 7 })]
    const r = matchRoster([file({ grade: 2, korean_class: '솔', class_number: 7 }), file({ grade: 1, korean_class: '대', class_number: 5 })], students)
    expect(summary(r)).toEqual(['match:g2', 'match:g1'])
    expect(r.missing).toEqual([])
  })

  it('asks rather than guesses when two same-named rows could claim the same record', () => {
    // Last year's grade-1 Park Seo Joon is now in grade 2 with a new seat, and a new grade-1 Park Seo Joon arrives.
    const students = [db('old', { grade: 1, korean_class: '대', class_number: 5 })]
    const r = matchRoster([file({ grade: 1, korean_class: '매', class_number: 3 }), file({ grade: 2, korean_class: '솔', class_number: 8 })], students)
    expect(r.rows.map(x => x.status)).toEqual(['ambiguous', 'ambiguous'])
    expect(r.rows[0].candidates?.map(c => c.id)).toEqual(['old'])
    expect(r.rows[1].candidates?.map(c => c.id)).toEqual(['old'])
  })

  it('asks when one row has two same-named candidates', () => {
    const students = [db('g1', { grade: 1, class_number: 5 }), db('g2', { grade: 2, korean_class: '솔', class_number: 7 })]
    const r = matchRoster([file({ grade: 1, korean_class: '매', class_number: 9 })], students)
    expect(r.rows[0].status).toBe('ambiguous')
    // Same grade first.
    expect(r.rows[0].candidates?.map(c => c.id)).toEqual(['g1', 'g2'])
  })

  it('lists unmatched students of the uploaded grades as missing', () => {
    const r = matchRoster([file({ korean_name: '김아린', grade: 2 })], [db('gone', { korean_name: '최시아', grade: 2 }), db('other', { korean_name: '조아인', grade: 4 })])
    expect(r.missing.map(s => s.id)).toEqual(['gone'])
  })

  it('ignores inactive students', () => {
    const r = matchRoster([file()], [db('x', { is_active: false })])
    expect(r.rows[0].status).toBe('new')
  })
})
