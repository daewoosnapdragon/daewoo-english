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

const times = (html: string, s: string) => html.split(s).length - 1

describe('tighter spacing', () => {
  it('header and info are shorter', () => {
    const html = card()
    for (const s of ['padding:12px 28px', 'font-size:20px;font-weight:700', 'width:46px;height:46px', 'padding:8px 28px', 'padding:3px 0;border-bottom:1px solid #DFE4EB', 'width:84px;height:84px', 'font-size:24px;font-weight:800;color:#647FBC']) expect(html).toContain(s)
    expect(html).not.toContain('font-size:22px')
    expect(html).not.toContain('width:104px')
  })
  it('score boxes put percent and letter on one line', () => {
    const html = card()
    for (const s of ['padding:10px 28px 12px', 'padding:8px 6px 9px', 'font-size:23px;font-weight:800', 'font-size:15px;font-weight:700']) expect(html).toContain(s)
    expect(html).not.toContain('padding:14px 8px')
    expect(html).not.toContain('font-size:26px')
  })
  it('na tiles use the same compact padding', () => {
    const html = card({ domainNa: { phonics: true }, domainGrades: { ...data.domainGrades, writing: null } })
    expect(times(html, 'padding:8px 6px 9px')).toBeGreaterThanOrEqual(5)
    expect(html).not.toContain('padding:14px 8px')
  })
  it('comparison rows are closer', () => {
    const html = card()
    for (const s of ['padding:9px 28px 8px', 'padding:2.5px 0', 'height:12px']) expect(html).toContain(s)
    expect(html).not.toContain('height:15px')
    expect(html).not.toContain('padding:6px 0')
  })
  it('comment band and grading scale are tighter', () => {
    const html = card()
    for (const s of ['padding:12px 16px', 'padding:10px 28px;border-bottom', 'font-size:14px;font-weight:700;color:#1e293b;margin-bottom:6px', 'padding:8px 28px', 'margin-top:7px;padding-top:6px']) expect(html).toContain(s)
  })
  it('label sizes did not change', () => {
    const html = card()
    for (const s of ['font-size:9px;color:#94a3b8;font-weight:600', 'font-size:11px;font-weight:600;color:#475569', 'font-size:12px;font-weight:700;color:#1e3a8a', 'font-size:10px;color:#b45309', 'font-size:9px;display:inline-flex']) expect(html).toContain(s)
  })
  it('shrink script reads the box padding', () => {
    const js = reportCardShrinkScript(false)
    expect(js).toContain('paddingTop')
    expect(js).not.toContain('- 32 -')
  })
})

describe('fit width', () => {
  it('the card is fitted at the printed width, not wider', () => {
    for (const css of [reportCardCss(false), reportCardCss(true)]) {
      expect(css).toContain('max-width:194mm')
      expect(css).not.toContain('max-width:760px')
    }
  })
})
