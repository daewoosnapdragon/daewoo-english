// The printed report card: one A4 page per student, built as an HTML string
// for the single print, the batch print and the batch print preview. Pure
// (no Supabase, no React) so it can be tested. The shared report helpers
// (domains, grading scale, letter colours, staff names) live here too and
// ReportsView imports them.
import { percentToLetter } from '@/lib/utils'

export const prEsc = (v: any) => String(v ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] as string))

export const DOMAINS = ['reading', 'phonics', 'writing', 'speaking', 'language'] as const
export type Domain = typeof DOMAINS[number]
export const DOMAIN_SHORT: Record<string, string> = {
  reading: 'Reading', phonics: 'Phonics', writing: 'Writing', speaking: 'Speaking & Listening', language: 'Language Standards',
}

export const SCALE_DISPLAY = [
  { letter: 'A+', range: '97-100%' }, { letter: 'A', range: '93-96%' }, { letter: 'A-', range: '90-92%' },
  { letter: 'B+', range: '87-89%' }, { letter: 'B', range: '83-86%' }, { letter: 'B-', range: '80-82%' },
  { letter: 'C+', range: '77-79%' }, { letter: 'C', range: '73-76%' }, { letter: 'C-', range: '70-72%' },
  { letter: 'D+', range: '67-69%' }, { letter: 'D', range: '63-66%' }, { letter: 'D-', range: '60-62%' },
  { letter: 'E', range: '0-59%' },
]

// One letter scale for the whole app (see percentToLetter).
export function getLetterGrade(score: number): string { return percentToLetter(score) }

export type ReportStaff = { principalName: string; principalNameKo: string; teamManager: string }
export const REPORT_STAFF_DEFAULT: ReportStaff = { principalName: 'Kwak Cheol Ok', principalNameKo: '', teamManager: 'Victoria Park' }

export const principalHtml = (d: any) => `${prEsc(d.principalName || REPORT_STAFF_DEFAULT.principalName)}${d.principalNameKo ? ` <span style="font-weight:500;color:#94a3b8">${prEsc(d.principalNameKo)}</span>` : ''}`

export function letterColor(l: string): string {
  if (l.startsWith('A')) return '#16a34a'; if (l.startsWith('B')) return '#2563eb'
  if (l.startsWith('C')) return '#d97706'; if (l.startsWith('D')) return '#dc2626'; return '#dc2626'
}

export function tileBgPrint(v: number): { bg: string; border: string } {
  if (v >= 90) return { bg: '#f0fdf4', border: '#bbf7d0' }
  if (v >= 80) return { bg: '#eff6ff', border: '#bfdbfe' }
  if (v >= 70) return { bg: '#fffbeb', border: '#fde68a' }
  return { bg: '#fef2f2', border: '#fecaca' }
}

// Radar / growth palette — Student vs Class made deliberately high-contrast
export const RADAR_STUDENT = '#1e3a8a'   // bold navy
export const RADAR_CLASS = '#f59e0b'     // amber

// Growth vs previous semester — returns null when no comparison is possible
export function growthDelta(curr: number | null | undefined, prev: number | null | undefined):
  { arrow: string; val: string; color: string } | null {
  if (curr == null || prev == null) return null
  const diff = curr - prev
  if (Math.abs(diff) < 0.05) return { arrow: '±', val: '0', color: '#94a3b8' }
  const up = diff > 0
  return { arrow: up ? '▲' : '▼', val: Math.abs(diff).toFixed(1), color: up ? '#16a34a' : '#dc2626' }
}

// ─── Report Card HTML (shared by single + batch print) ──────────────

// Horizontal student-vs-class bars, one row per domain.
// Student score shown unrounded; class average printed as a number too.
function comparisonBarsHtml(domainGrades: Record<string, number | null>, domainNa: Record<string, boolean>, classAverages: Record<string, number | null>): string {
  return DOMAINS.map(dom => {
    const na = !!domainNa[dom]
    const v = na ? null : domainGrades[dom]
    const cv = classAverages?.[dom]
    if (na || v == null) {
      return `<div style="display:grid;grid-template-columns:118px 1fr;align-items:center;gap:14px;padding:2.5px 0">
        <div style="font-size:11px;font-weight:600;color:#475569">${DOMAIN_SHORT[dom]}</div>
        <div style="font-size:10px;color:#94a3b8;font-style:italic">${na ? 'N/A — not assessed' : 'No grade recorded'}</div>
      </div>`
    }
    const w = Math.max(2, Math.min(100, v))
    const tick = cv != null ? `<div style="position:absolute;top:-3px;bottom:-3px;left:${Math.min(100, cv)}%;width:0;border-left:2px dashed ${RADAR_CLASS}"></div>` : ''
    return `<div style="display:grid;grid-template-columns:118px 1fr 44px 62px;align-items:center;gap:14px;padding:2.5px 0">
      <div style="font-size:11px;font-weight:600;color:#475569">${DOMAIN_SHORT[dom]}</div>
      <div style="position:relative;height:12px;background:#EDF1F8;border-radius:8px;border:1px solid #DFE4EB">
        <div style="position:absolute;left:0;top:0;bottom:0;width:${w}%;background:${RADAR_STUDENT};border-radius:8px"></div>
        ${tick}
      </div>
      <div style="font-size:12px;font-weight:700;color:${RADAR_STUDENT};white-space:nowrap;text-align:right">${v.toFixed(1)}</div>
      <div style="font-size:10px;color:#b45309;white-space:nowrap;text-align:right">${cv != null ? 'avg ' + cv.toFixed(1) : ''}</div>
    </div>`
  }).join('')
}

// Full report card page (header → info → tiles → comparison → comment → scale).
// The comment band flexes to fill the page; its box is class="cmt" so the print
// wrapper's shrink script can auto-fit a long comment to one page.
export function reportCardHtml(s: any, d: any, comment: string, commentSkipped: boolean, hideComparison: boolean): string {
  const gc = d.overallGrade != null ? letterColor(d.overallLetter) : '#94a3b8'
  const pct = (d.overallGrade || 0) / 100
  const radius = 50, stroke = 8, circ = 2 * Math.PI * radius
  const displayGrade = d.semesterGrade || s.grade
  const displayClass = d.semesterClass || s.english_class
  // Semester-over-semester comparison is disabled for all grades
  const hideGrowth = true
  const overallDelta = hideGrowth ? null : growthDelta(d.overallGrade, d.prevOverall)

  const tiles = DOMAINS.map((dom) => {
    if (d.domainNa[dom]) return `<div style="text-align:center;padding:8px 6px 9px;border:1.5px solid #e2e8f0;border-radius:10px;background:#f5f5f5">
      <div style="font-size:11px;color:#64748b;font-weight:600">${DOMAIN_SHORT[dom]}</div>
      <div style="display:flex;align-items:baseline;justify-content:center;gap:6px;margin-top:3px"><span style="font-size:20px;font-weight:800;color:#94a3b8">N/A</span><span style="font-size:9px;color:#94a3b8">Not assessed</span></div>
    </div>`
    const v = d.domainGrades[dom]; if (v == null) return '<div style="text-align:center;padding:8px 6px 9px;border:1.5px solid #e2e8f0;border-radius:10px">--</div>'
    const g = getLetterGrade(v); const t = tileBgPrint(v)
    const dlt = hideGrowth ? null : growthDelta(v, d.prevDomainGrades?.[dom])
    return `<div style="text-align:center;padding:8px 6px 9px;background:${t.bg};border:1.5px solid ${t.border};border-radius:10px">
      <div style="font-size:11px;color:#64748b;font-weight:600">${DOMAIN_SHORT[dom]}</div>
      <div style="display:flex;align-items:baseline;justify-content:center;gap:7px;margin-top:3px"><span style="font-size:23px;font-weight:800;color:#1e293b">${v.toFixed(1)}%</span><span style="font-size:15px;font-weight:700;color:${letterColor(g)}">${g}</span></div>
      ${dlt ? `<div style="font-size:9px;font-weight:700;color:${dlt.color};margin-top:2px">${dlt.arrow} ${dlt.val}</div>` : ''}
    </div>`
  }).join('')

  const scaleHtml = SCALE_DISPLAY.map((r: any) => `<span style="padding:2px 5px;border-radius:4px;background:#EDF1F8;border:1px solid #C8CED8;font-size:9px;display:inline-flex;gap:4px;margin:1px"><strong style="color:${letterColor(r.letter)}">${r.letter}</strong><span style="color:#94a3b8">${r.range}</span></span>`).join(' ')

  const comparisonBand = hideComparison ? '' : `<div style="background:#fdfcfa;padding:9px 28px 8px;border-bottom:1px solid #C8CED8">
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:3px">
      <div style="font-size:10px;letter-spacing:2px;text-transform:uppercase;color:#94a3b8;font-weight:600">Class Comparison</div>
      <div style="font-size:8px;color:#94a3b8"><span style="display:inline-flex;align-items:center;gap:4px;margin-right:12px"><span style="width:14px;height:8px;border-radius:2px;background:${RADAR_STUDENT};display:inline-block"></span> This student</span><span style="display:inline-flex;align-items:center;gap:4px"><span style="display:inline-block;border-left:2px dashed ${RADAR_CLASS};height:11px"></span> Class average</span></div>
    </div>
    ${comparisonBarsHtml(d.domainGrades, d.domainNa, d.classAverages || {})}
  </div>`

  const commentInner = commentSkipped
    ? `<div style="flex:1 1 auto;display:flex;align-items:center;justify-content:center;color:#cbd5e1;font-style:italic;font-size:12px">Comment intentionally omitted for this student.</div>`
    : `<div style="font-size:14px;font-weight:700;color:#1e293b;margin-bottom:6px">${d.teacherName} Teacher<span style="font-weight:400;color:#94a3b8;font-size:11px"> &middot; ${displayClass} Class</span></div>
       <div class="cmt" style="flex:1 1 auto;min-height:0;overflow:hidden;background:#fafaf8;border-radius:10px;padding:12px 16px;border:1px solid #C8CED8"><div class="cmt-body" style="font-size:16px;line-height:1.65;color:#374151;white-space:pre-wrap">${comment || '<em style="color:#94a3b8">No comment entered.</em>'}</div></div>`

  return `<div class="card">
  <div style="background:#647FBC;padding:12px 28px;color:white;display:flex;justify-content:space-between;align-items:center">
    <div><div style="font-size:10px;opacity:0.5;letter-spacing:2.5px;text-transform:uppercase">Daewoo Elementary School</div>
    <div style="font-size:20px;font-weight:700;margin-top:2px;font-family:Georgia,serif">${d.semesterName} Report Card</div>
    <div style="font-size:11px;opacity:0.75;margin-top:2px;font-weight:600;letter-spacing:0.5px">Daewoo English Village</div></div>
    <div style="width:46px;height:46px;border-radius:50%;background:rgba(255,255,255,0.95);display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,0.2)"><img src="/logo.png" style="width:32px;height:32px;object-fit:contain" onerror="this.style.display='none'" /></div>
  </div>
  <div style="background:#fdfcfa;padding:8px 28px;border-bottom:1px solid #C8CED8">
    <div style="display:grid;grid-template-columns:1.2fr 0.8fr 0.8fr 0.8fr auto;gap:0 14px">
      <div style="padding:3px 0;border-bottom:1px solid #DFE4EB"><div style="font-size:9px;color:#94a3b8;font-weight:600">Name</div><div style="font-size:13px;font-weight:700;margin-top:1px">${s.korean_name}  ${s.english_name}</div></div>
      <div style="padding:3px 0;border-bottom:1px solid #DFE4EB"><div style="font-size:9px;color:#94a3b8;font-weight:600">Grade</div><div style="font-size:13px;font-weight:600;margin-top:1px">${displayGrade}</div></div>
      <div style="padding:3px 0;border-bottom:1px solid #DFE4EB"><div style="font-size:9px;color:#94a3b8;font-weight:600">Korean Class</div><div style="font-size:13px;font-weight:600;margin-top:1px">${s.korean_class}반</div></div>
      <div style="padding:3px 0;border-bottom:1px solid #DFE4EB"><div style="font-size:9px;color:#94a3b8;font-weight:600">Class Number</div><div style="font-size:13px;font-weight:600;margin-top:1px">${s.class_number}번</div></div>
      <div style="grid-row:1/3;display:flex;align-items:center;justify-content:center;padding-left:8px">
        <div style="position:relative;width:84px;height:84px">
          <svg width="84" height="84" viewBox="0 0 120 120"><circle cx="60" cy="60" r="${radius}" fill="none" stroke="#C8CED8" stroke-width="${stroke}"/>
          <circle cx="60" cy="60" r="${radius}" fill="none" stroke="${gc}" stroke-width="${stroke}" stroke-dasharray="${pct * circ} ${circ}" stroke-linecap="round" transform="rotate(-90 60 60)"/></svg>
          <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center">
            <div style="font-size:24px;font-weight:800;color:#647FBC;line-height:1.05">${d.overallLetter}</div>
            <div style="font-size:12px;font-weight:600;color:#64748b">${d.overallGrade != null ? d.overallGrade.toFixed(1) + '%' : ''}</div>
            ${overallDelta ? `<div style="font-size:9px;font-weight:700;color:${overallDelta.color};line-height:1.2">${overallDelta.arrow} ${overallDelta.val}</div>` : ''}
          </div>
        </div>
      </div>
      <div style="padding:3px 0;border-bottom:1px solid #DFE4EB"><div style="font-size:9px;color:#94a3b8;font-weight:600">English Class</div><div style="font-size:13px;font-weight:600;margin-top:1px">${displayClass}</div></div>
      <div style="padding:3px 0;border-bottom:1px solid #DFE4EB"><div style="font-size:9px;color:#94a3b8;font-weight:600">Teacher</div><div style="font-size:13px;font-weight:600;margin-top:1px">${d.teacherName}</div></div>
      <div style="padding:3px 0;border-bottom:1px solid #DFE4EB"><div style="font-size:9px;color:#94a3b8;font-weight:600">Team Manager</div><div style="font-size:13px;font-weight:600;margin-top:1px">${prEsc(d.teamManager || REPORT_STAFF_DEFAULT.teamManager)}</div></div>
      <div style="padding:3px 0;border-bottom:1px solid #DFE4EB"><div style="font-size:9px;color:#94a3b8;font-weight:600">Principal</div><div style="font-size:13px;font-weight:600;margin-top:1px">${principalHtml(d)}</div></div>
    </div>
  </div>
  <div style="background:#fdfcfa;padding:10px 28px 12px;border-bottom:1px solid #C8CED8">
    <div style="font-size:10px;letter-spacing:2px;text-transform:uppercase;color:#94a3b8;font-weight:600;margin-bottom:7px">Academic Performance${(!hideGrowth && d.prevSemesterName) ? `<span style="text-transform:none;letter-spacing:0;font-weight:500;color:#b8b0a6"> &nbsp;·&nbsp; ▲▼ change vs ${d.prevSemesterName}</span>` : ''}</div>
    <div style="display:grid;grid-template-columns:repeat(5,1fr);gap:8px">${tiles}</div>
  </div>
  ${comparisonBand}
  <div style="background:#fdfcfa;padding:10px 28px;border-bottom:1px solid #C8CED8;flex:1 1 auto;min-height:0;overflow:hidden;display:flex;flex-direction:column">
    ${commentSkipped ? '' : `<div style="font-size:10px;letter-spacing:2px;text-transform:uppercase;color:#94a3b8;font-weight:600;margin-bottom:6px">Teacher's Comment</div>`}
    ${commentInner}
  </div>
  <div style="background:#fdfcfa;padding:8px 28px">
    <div style="font-size:10px;letter-spacing:2px;text-transform:uppercase;color:#94a3b8;font-weight:600;margin-bottom:4px">Grading Scale</div>
    <div style="display:flex;gap:1px;flex-wrap:wrap">${scaleHtml}</div>
    <div style="text-align:center;margin-top:7px;padding-top:6px;border-top:1px solid #C8CED8;font-size:10px;color:#b8b0a6;letter-spacing:1px">Daewoo Elementary School · Daewoo English Village · ${d.semesterName}</div>
  </div>
  </div>`
}

// One-page card CSS; the card is a fixed-height flex column so the comment box is bounded.
export function reportCardCss(batch: boolean): string {
  return `*{box-sizing:border-box}
  body{font-family:'Segoe UI',Arial,sans-serif;padding:0;margin:0;color:#222;font-size:12px;background:#f5f0eb;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .card{max-width:760px;margin:24px auto;overflow:hidden;background:#f5f0eb;display:flex;flex-direction:column;height:281mm;border-radius:14px;box-shadow:0 2px 12px rgba(0,0,0,0.08)${batch ? ';page-break-after:always;break-after:page' : ''}}
  ${batch ? '.card:last-child{page-break-after:auto;break-after:auto}' : ''}
  @media print{@page{size:A4;margin:8mm}body{padding:0}.card{height:281mm;margin:0;box-shadow:none;border-radius:0}}`
}

// Fits each comment's font to its page-bounded box, then optionally prints.
// Runs after fonts + layout have settled and leaves a safety margin, because the
// print raster can render a hair taller than the on-screen measurement — without
// the margin an off-by-one-line overflow gets clipped by the fixed-height card.
export function reportCardShrinkScript(autoPrint: boolean, maxFs = 24): string {
  return `<script>
  function fitComments(){
    document.querySelectorAll('.cmt').forEach(function(box){
      var body = box.querySelector('.cmt-body'); if (!body) return;
      // Available inner height of the (flex-filled, page-bounded) box, minus padding,
      // minus a safety margin (~1.5 lines) so print rounding can never clip the last line.
      // We size the TEXT element — a flex-grown box reports scrollHeight === clientHeight
      // until it actually overflows, so the box's own scrollHeight can't be measured.
      var SAFE = 22;
      var bs = getComputedStyle(box), pad = (parseFloat(bs.paddingTop) || 0) + (parseFloat(bs.paddingBottom) || 0);
      var target = box.clientHeight - pad - SAFE;
      var fs = parseFloat(getComputedStyle(body).fontSize) || 16, g = 0;
      // Grow the text to fill the box (kills dead space under short comments)
      while (body.scrollHeight <= target && fs < ${maxFs} && g < 80) { fs += 0.5; body.style.fontSize = fs + 'px'; g++; }
      // Shrink until the text fits within target — down to a small floor rather than overflow
      g = 0;
      while (body.scrollHeight > target && fs > 8 && g < 200) { fs -= 0.5; body.style.fontSize = fs + 'px'; body.style.lineHeight = (fs > 12 ? 1.5 : 1.4).toString(); g++; }
    });
    ${autoPrint ? 'setTimeout(function(){ window.print(); }, 80);' : ''}
  }
  window.addEventListener('load', function(){
    var ready = (document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve();
    ready.then(function(){ requestAnimationFrame(function(){ requestAnimationFrame(fitComments); }); });
  });
  </script>`
}
