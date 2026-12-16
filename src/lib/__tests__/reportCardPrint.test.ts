import { describe, it, expect } from 'vitest'
import { reportCardHtml, reportCardCss, reportCardShrinkScript } from '@/components/reports/reportCardPrint'

const student = { korean_name: '강주안', english_name: 'Kang Ju Ahn', grade: 4, korean_class: '솔', class_number: 2, english_class: 'Lily' }
const data = {
  semesterName: 'Fall 2026', teacherName: 'Megan', overallGrade: 84.9, overallLetter: 'B',
  domainGrades: { reading: 77.3, phonics: 70, writing: 84, speaking: 93.3, language: 99.8 } as Record<string, number | null>,
  domainNa: {} as Record<string, boolean>,
  classAverages: { reading: 70.3, phonics: 79.8, writing: 69.1, speaking: 90.3, language: 91.5 },
  principalName: 'Ban Jeong Og', principalNameKo: '반정옥', teamManager: 'Victoria Park',
}
const card = (over: Partial<typeof data> = {}, hide = false) => reportCardHtml(student, { ...data, ...over }, 'A comment.', false, hide)

describe('printed report card', () => {
  it('builds one card with every section', () => {
    const html = card()
    for (const s of ['class="card"', 'Fall 2026 Report Card', 'Academic Performance', 'Class Comparison', 'class="cmt"', 'Grading Scale', '77.3%', 'avg 70.3', '반정옥']) expect(html).toContain(s)
  })
  it('hiding the comparison drops only that band', () => {
    const html = card({}, true)
    expect(html).not.toContain('Class Comparison')
    expect(html).toContain('class="cmt"')
    expect(html).toContain('77.3%')
  })
  it('a skipped comment prints the omitted note', () => {
    const html = reportCardHtml(student, data, '', true, false)
    expect(html).toContain('Comment intentionally omitted')
    expect(html).not.toContain('class="cmt"')
  })
  it('an N/A area prints N/A', () => {
    const html = card({ domainNa: { phonics: true } })
    expect(html).toContain('Not assessed')
    expect(html).toContain('N/A — not assessed')
  })
  it('css is one A4 page per card', () => {
    const batch = reportCardCss(true)
    for (const s of ['size:A4', 'height:281mm', 'break-after:page']) expect(batch).toContain(s)
    expect(reportCardCss(false)).not.toContain('break-after:page')
  })
  it('shrink script keeps its limits', () => {
    const plain = reportCardShrinkScript(false)
    for (const s of ['fs < 24', 'fs > 8', 'SAFE = 22']) expect(plain).toContain(s)
    expect(plain).not.toContain('window.print')
    const prog = reportCardShrinkScript(true, 15)
    expect(prog).toContain('fs < 15')
    expect(prog).toContain('window.print')
  })
})
