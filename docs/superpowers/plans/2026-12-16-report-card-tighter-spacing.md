# Report Card Tighter Spacing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Shrink the empty space on the printed report card so a long teacher comment auto-fits at a readable size, while the card stays one A4 page.

**Architecture:** The printed card is built as an HTML string by `reportCardHtml` inside the 3,200-line `ReportsView.tsx`, which cannot be imported in the node test environment (it pulls in Supabase and React). Task 1 moves the printed-card builder and the helpers it needs, unchanged, into a pure module `src/components/reports/reportCardPrint.ts` (same pattern as `src/components/grades/rubricPrint.ts`) and pins today's output with tests. Task 2 changes the spacing values in that module, test-first. The auto-fit script is moved but not changed.

**Tech Stack:** Next.js 14, TypeScript, vitest (node environment), Playwright (preinstalled in this container) for the one-page check only.

**Spec:** `docs/superpowers/specs/2026-12-16-report-card-tighter-spacing-design.md`

## Global Constraints

- Only the printed card changes (single print, batch print, and the batch print preview built from the same functions). The on-screen React card in `ReportsView.tsx` (around line 894) and the progress report keep their look.
- Text sizes that must not change: info labels 9px, info values 13px, eyebrow headings 10px, score-box area names 11px, comparison labels 11px / values 12px / "avg" 10px, legend 8px, teacher name line 11px suffix, grading chips 9px, footer 10px.
- The only text sizes that shrink: title 22px → 20px, overall ring letter 27px → 24px and percent 13px → 12px, score-box percent 26px → 23px (letter becomes 15px on the same line). The teacher name stays 14px.
- `reportCardShrinkScript` keeps its behavior: grows to `maxFs` (24 by default), shrinks to an 8px floor, safety margin 22px. It now reads the comment box's real padding from computed style instead of the hard-coded `32`, because the box padding changes.
- No manual comment-size setting, no editor warning, no new sections.
- One page per card, always.

## Review Focus

1. **A much longer comment (about 500 words):** still one page; the comment shrinks, the end is not cut off. Pinned in Task 2 Step 6 (case `long500`).
2. **Class comparison hidden:** the comment grows into the freed space but stops at 24px; still one page. Task 2 Step 6 (case `hidden`).
3. **An N/A or ungraded area:** its score box is the same height as the graded boxes, so the row stays even. Task 2 Step 1 test `na tiles use the same compact padding`.
4. **Long names** (long English name plus Korean name, long principal name that wraps): the info block grows but the card stays one page. Task 2 Step 6 (case `longNames`).
5. **Batch printing a class:** every card lands on its own page; the PDF page count equals the number of students. Task 2 Step 6 (case `batch`).

---

### Task 1: Move the printed report card into its own module (no visual change)

**Files:**
- Create: `src/components/reports/reportCardPrint.ts`
- Modify: `src/components/reports/ReportsView.tsx`
- Test: `src/lib/__tests__/reportCardPrint.test.ts`

**Interfaces:**
- Produces (all exported from `@/components/reports/reportCardPrint`), moved verbatim from `ReportsView.tsx`:
  - `DOMAINS` (`readonly ['reading','phonics','writing','speaking','language']`), `type Domain`, `DOMAIN_SHORT: Record<string,string>`
  - `SCALE_DISPLAY: { letter: string; range: string }[]`
  - `type ReportStaff`, `REPORT_STAFF_DEFAULT: ReportStaff`, `principalHtml(d: any): string`
  - `prEsc(v: any): string`, `letterColor(l: string): string`, `getLetterGrade(score: number): string`, `tileBgPrint(v: number): { bg: string; border: string }`
  - `RADAR_STUDENT`, `RADAR_CLASS`, `growthDelta(curr, prev)`
  - `reportCardHtml(s: any, d: any, comment: string, commentSkipped: boolean, hideComparison: boolean): string`
  - `reportCardCss(batch: boolean): string`
  - `reportCardShrinkScript(autoPrint: boolean, maxFs?: number): string`
  - `comparisonBarsHtml` stays private to the module.
- `loadReportStaff` (uses Supabase) stays in `ReportsView.tsx` and imports `REPORT_STAFF_DEFAULT` / `ReportStaff`.

- [ ] **Step 1: Install dependencies**

Run: `npm ci`
Expected: completes; `npx vitest --version` prints 2.x.

- [ ] **Step 2: Write the characterization tests**

Fixture shared by both tasks (put at the top of the test file):

```ts
const student = { korean_name: '강주안', english_name: 'Kang Ju Ahn', grade: 4, korean_class: '솔', class_number: 2, english_class: 'Lily' }
const data = {
  semesterName: 'Fall 2026', teacherName: 'Megan', overallGrade: 84.9, overallLetter: 'B',
  domainGrades: { reading: 77.3, phonics: 70, writing: 84, speaking: 93.3, language: 99.8 },
  domainNa: {}, classAverages: { reading: 70.3, phonics: 79.8, writing: 69.1, speaking: 90.3, language: 91.5 },
  principalName: 'Ban Jeong Og', principalNameKo: '반정옥', teamManager: 'Victoria Park',
}
const card = (over: Partial<typeof data> = {}, hide = false) => reportCardHtml(student, { ...data, ...over }, 'A comment.', false, hide)
```

Tests in `describe('printed report card')`:
- `builds one card with every section`: output contains `class="card"`, `Fall 2026 Report Card`, `Academic Performance`, `Class Comparison`, `class="cmt"`, `Grading Scale`, `77.3%`, `avg 70.3`, `반정옥`.
- `hiding the comparison drops only that band`: `card({}, true)` does not contain `Class Comparison` and still contains `class="cmt"` and `77.3%`.
- `a skipped comment prints the omitted note`: `reportCardHtml(student, data, '', true, false)` contains `Comment intentionally omitted` and not `class="cmt"`.
- `an N/A area prints N/A`: `card({ domainNa: { phonics: true } })` contains `Not assessed` and `N/A — not assessed`.
- `css is one A4 page per card`: `reportCardCss(true)` contains `size:A4`, `height:281mm`, `break-after:page`; `reportCardCss(false)` does not contain `break-after:page`.
- `shrink script keeps its limits`: `reportCardShrinkScript(false)` contains `fs < 24`, `fs > 8`, `SAFE = 22`, and not `window.print`; `reportCardShrinkScript(true, 15)` contains `fs < 15` and `window.print`.

- [ ] **Step 3: Run tests to verify they fail**

Run: `npx vitest run src/lib/__tests__/reportCardPrint.test.ts`
Expected: FAIL, cannot resolve `@/components/reports/reportCardPrint`.

- [ ] **Step 4: Move the code**

Cut the listed definitions out of `ReportsView.tsx` into `reportCardPrint.ts` unchanged, add `export`, import `percentToLetter` from `@/lib/utils` for `getLetterGrade`, and add one import line in `ReportsView.tsx` for every name it still uses. Leave `DOMAIN_LONG`, `DOMAIN_PRINT`, `tileBgClass`, `PR` and the progress-report builders where they are.

- [ ] **Step 5: Run tests and type-check**

Run: `npx vitest run src/lib/__tests__/reportCardPrint.test.ts && npx tsc --noEmit -p .`
Expected: all 6 tests PASS; `tsc` exits 0 (or reports only errors that also appear on `git stash` of this task).

- [ ] **Step 6: Run the whole suite**

Run: `npm test`
Expected: PASS, same count as before plus 6.

- [ ] **Step 7: Commit**

```bash
git add src/components/reports/reportCardPrint.ts src/components/reports/ReportsView.tsx src/lib/__tests__/reportCardPrint.test.ts
git commit -m "Report card print: move the printed card into its own module (no change to how it looks)"
```

---

### Task 2: Tighter spacing on the printed card

**Files:**
- Modify: `src/components/reports/reportCardPrint.ts`
- Modify: `src/content/whats-new.ts` (one entry, in the file's existing style)
- Test: `src/lib/__tests__/reportCardPrint.test.ts`

**Interfaces:**
- Consumes: everything Task 1 produces; no signature changes.

- [ ] **Step 1: Write the failing tests**

Add `describe('tighter spacing')` using the Task 1 fixture. Each test asserts substrings of `card()` (style strings as written in the module):

- `header and info are shorter`: contains `padding:12px 28px`, `font-size:20px;font-weight:700`, `width:46px;height:46px`, `padding:8px 28px`, `padding:3px 0;border-bottom:1px solid #DFE4EB`, `width:84px;height:84px`, `font-size:24px;font-weight:800;color:#647FBC`. Does not contain `font-size:22px` or `width:104px`.
- `score boxes put percent and letter on one line`: contains `padding:10px 28px 12px`, `padding:8px 6px 9px`, `font-size:23px;font-weight:800`, `font-size:15px;font-weight:700`. Does not contain `padding:14px 8px` or `font-size:26px`.
- `na tiles use the same compact padding`: `card({ domainNa: { phonics: true }, domainGrades: { ...data.domainGrades, writing: null } })` contains `padding:8px 6px 9px` at least 5 times and does not contain `padding:14px 8px`.
- `comparison rows are closer`: contains `padding:9px 28px 8px`, `padding:2.5px 0`, `height:12px`. Does not contain `height:15px` or `padding:6px 0`.
- `comment band and grading scale are tighter`: contains `padding:12px 16px` (comment box), `padding:10px 28px;border-bottom` (comment band), `font-size:14px;font-weight:700;color:#1e293b;margin-bottom:6px` (teacher name keeps its size), `padding:8px 28px` (scale band), `margin-top:7px;padding-top:6px`.
- `label sizes did not change`: contains `font-size:9px;color:#94a3b8;font-weight:600`, `font-size:11px;font-weight:600;color:#475569`, `font-size:12px;font-weight:700;color:#1e3a8a`, `font-size:10px;color:#b45309`, and the grading chip `font-size:9px`.
- `shrink script reads the box padding`: `reportCardShrinkScript(false)` contains `paddingTop` and does not contain `- 32 -`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/lib/__tests__/reportCardPrint.test.ts`
Expected: the 7 new tests FAIL; the 6 Task 1 tests PASS.

- [ ] **Step 3: Change the spacing in `reportCardHtml` and `comparisonBarsHtml`**

Use the spec's values (spec section "The change"). Pinned details the spec leaves open:
- Graded score box: `padding:8px 6px 9px;border-radius:10px`; area name 11px; then one flex row `align-items:baseline;justify-content:center;gap:7px;margin-top:3px` holding the percent (23px, weight 800) and the letter (15px, weight 700, `letterColor`). The hidden growth line stays as is.
- N/A box and the `--` box: same `padding:8px 6px 9px;border-radius:10px`; N/A shows the area name, then `N/A` (20px, weight 800) and `Not assessed` (9px) on one baseline row.
- Score-box grid gap 10px → 8px; eyebrow margin-bottom 12px → 7px (Academic Performance), 8px → 3px (Class Comparison header row), 10px → 6px (Teacher's Comment), 8px → 4px (Grading Scale).
- Grading chips: horizontal padding 7px → 5px, row gap 3px → 1px, still `flex-wrap:wrap`.

- [ ] **Step 4: Change the shrink script's padding read**

In `reportCardShrinkScript`, replace the literal `32` with the box's computed `paddingTop + paddingBottom`. Nothing else in the script changes.

- [ ] **Step 5: Run tests**

Run: `npm test`
Expected: all PASS (13 report card tests).

- [ ] **Step 6: One-page check in a real browser (not committed)**

In the session scratchpad: bundle the module with `npx esbuild src/components/reports/reportCardPrint.ts --bundle --format=esm --alias:@=./src --outfile=<scratch>/rcp.mjs`, then a Playwright script that, for each case, writes `<style>reportCardCss(batch)</style>` + card(s) + `reportCardShrinkScript(false)` into a page at viewport width 760, waits for fonts and two animation frames, reads each `.cmt-body` font size and whether its `scrollHeight` exceeds the `.cmt` inner height, then prints to PDF (A4, `printBackground`, `preferCSSPageSize`) and counts pages with `pdfinfo`.

Cases (the comment for `jua` is the 5-paragraph Ju Ahn comment in the spec's prototype; `long500` repeats its paragraphs to about 500 words):

| Case | Input | Expected |
|---|---|---|
| `jua` | fixture + Ju Ahn comment | font ≥ 13px, no overflow, 1 page |
| `short` | 2-sentence comment | font = 24px, 1 page |
| `long500` | about 500 words | no overflow, 1 page (font may be small) |
| `hidden` | Ju Ahn comment, comparison hidden | font > the `jua` font and ≤ 24px, 1 page |
| `longNames` | `english_name: 'Alexandria Montgomery-Kim'`, `principalName: 'Ban Jeong Og Kwak Cheol'` | no overflow, 1 page |
| `naArea` | phonics N/A, writing `null` | all 5 score boxes the same `offsetHeight`, 1 page |
| `batch` | 3 cards (`jua`, `short`, `hidden`) with `reportCardCss(true)` | 3 pages, no overflow |

Also render `jua` before (`git stash`) and after as PNGs and look at them side by side: the after card matches page 2 of the approved prototype PDF.

Expected: every row as in the table. If any case fails, fix the spacing in Step 3, not the test.

- [ ] **Step 7: Add the What's new entry**

One entry at the top of `WHATS_NEW` in `src/content/whats-new.ts`: `id: 'report-card-roomier-comment'`, date = the next Monday, `path: '/reports'`, `guide: 'report-cards'`, "You can now…" voice, saying printed report cards have less empty space so long comments print larger, and every card is still one page.

- [ ] **Step 8: Commit**

```bash
git add src/components/reports/reportCardPrint.ts src/lib/__tests__/reportCardPrint.test.ts src/content/whats-new.ts
git commit -m "Report card print: tighter spacing so long comments print at a readable size, still one page"
```
