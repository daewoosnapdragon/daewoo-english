# Lesson Plans month panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Beside the month on Lesson Plans, a panel of the units due this month (from Class plans, as it slides); drag or click one onto a day, choose its Students will lines in a small pop-up, and the row lands; teachers add their own units from the same panel; nothing already written ever changes.

**Architecture:** A pure helper (`src/lib/monthPanel.ts`) turns the class's drawn plan into cards (live / coming next / placed, n of N days, carry-over). The year-wide data Class plans already loads (weeks, holidays, linked rows, taps, anchors, drawn lines) moves into a shared hook (`useClassDrift`) used by both pages. The panel, pop-up and own-unit form are new components under `src/components/lessons/`, wired into `LessonPlanView.tsx` through one "add a row" path. Own units reuse `addOwnBook` and the unit/pacing/objective data functions.

**Tech Stack:** Next.js / React / TypeScript, Supabase JS, vitest. Lesson Plans is English-only.

**Spec:** `docs/superpowers/specs/2026-11-29-lesson-plans-from-the-plan-design.md`

## Global Constraints

- **Nothing existing changes.** The panel writes only when a teacher drops, clicks a day in click-to-place, presses Add in the pop-up, Undo, or ×. A drop **appends** a new row to the day (never fills an empty row, never replaces one). Rows the panel did not add are never edited, re-linked or removed. No writes on load. Copy last week, Move a day, printing and the parent calendar are unchanged.
- A dropped row is `linkedRow({ label: '', content: '' }, book, unit)` from `src/lib/planLinks.ts` (subject = the book's label, words = the unit's name, `unit_id`, `placement_id`); the day's Students will gets each chosen line through `addObjective`.
- Every write goes through the existing stale-write path (`writeDays` in LessonPlanView); a conflict means the row is not added and the existing toast reports it.
- Copy (verbatim): panel title "Due in {Month}"; card counter "{n} of {N} days"; "✓" prefix when n ≥ N; "{k} days left" (carry-over line); "coming next"; "Show placed"; "+ {k} more not on the plan · add them on Class plans"; pop-up: "Students will…", "…or write your own", "Cancel", "Add to {Mon}", "No lines yet for this unit. Write one below; it will be offered again on the next day."; toast "Added {unit} to {Tue 2 Dec}" with action "Undo"; "+ My own unit"; form fields "Unit name", "How long" (½, 1, 1½, 2, 3, 4 weeks), "Students will… (optional, one per line)", "Add".
- Days off: calendar days off and field trips for the grade (`loadAwayDays`), and the grade's no-class weekdays (`noClassOn`), are hatched and refuse drops and click-to-place.
- Own units: one book **My units** per class, grade and academic year (title "My units", kind 'Other', term = the half the month shown falls in via `termDates`, else 'year'); units get `default_weeks` = the chosen weeks and a pacing row at the end of the plan; lines typed in the form or in the pop-up are saved with `saveObjective` (silent on failure).
- Panel open by default when the month is ≥ `2027-01` (constant `PANEL_OPEN_FROM = '2027-01'`), folded before; the fold state is remembered per browser (`localStorage` key `lessons-panel-open`); hidden on print.
- Verify: `npx vitest run`; `rm -f tsconfig.tsbuildinfo && npx tsc --noEmit -p . | grep -E "monthPanel|useClassDrift|classDrift|ClassPlanView|LessonPlanView|MonthPanel|DropPopup|curriculumPlacementsData"` prints nothing (other files have older errors); `NEXT_PUBLIC_SUPABASE_URL=https://placeholder.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=placeholder npx next build` compiles.

## Review Focus

1. A day that already has typed rows: the dropped row is appended after them and the typed rows are byte-for-byte unchanged (Task 1 helper is pure; Task 4 test on the row-append function).
2. A stale-write conflict on drop: no row is added, the counter does not move, the existing conflict toast shows.
3. A unit with 3 linked days in November and none in December: December's card reads "2 days left" and "3 of 5 days".
4. A book assigned but with no pacing rows: no cards, only "+ k more not on the plan · add them on Class plans".
5. Grade 5 Monday (no class): hatched, refuses drop and click-to-place; a field-trip day likewise.

---

### Task 1: Month cards (pure)

**Files:**
- Create: `src/lib/monthPanel.ts`
- Test: `src/lib/__tests__/monthPanel.test.ts`

**Interfaces:**
- Consumes: `LinkedDay` from `@/lib/lessonSync`; `CurriculumPlacement`, `CurriculumPacing`, `Week`, `addDays`, `mondayOf` from `@/lib/curriculumPacing`; `ClassBook`, `BookUnit` from `@/lib/planLinks`; `PlanDay`, `bookPattern` from `@/lib/lessonSync`; `ScheduleRules`, `noClassOn` from `@/lib/scheduleRules`.
- Produces:
  ```ts
  export interface Card { placementId: string; unitId: string; badge: string; name: string; N: number; n: number; state: 'live' | 'next' | 'placed'; carryOver: number; bank: BankLine[] }
  export interface BookGroup { book: ClassBook; cards: Card[]; notOnPlan: number }
  export function daysPerWeek(weeks: Record<string, (PlanDay | null)[]>, placementId: string, upToMonday: string, dayOff: (date: string) => boolean, schoolDays: number): number
  // weeks: Monday → that week's 5 days (Mon..Fri); the latest week with Monday ≤ upToMonday that has a row for the placement and no day off; its distinct weekdays with a row; else schoolDays
  export function touchesMonth(span: { start: number; weeks: number }, teachingWeekMondays: string[], monthFirst: string, monthLast: string): boolean
  // teachingWeekMondays[i] = the Monday of teaching week i (holidays skipped); a span [start, start+weeks) touches the month when any of its weeks' Mon..Fri falls in it
  export function monthCards(input: { books: ClassBook[]; drawn: Map<string, { start: number; weeks: number[] }>; rows: Map<string, CurriculumPacing[]>; teachingWeekMondays: string[]; linked: LinkedDay[]; monthFirst: string; monthLast: string; dpw: (placementId: string) => number }): BookGroup[]
  // The panel is one class and grade at a time. drawn: per placement, the drawn start (teaching weeks) and per-row weeks; rows: master pacing rows per placement in plan order; teachingWeekMondays: the shown grade's; linked: this class+grade's linked days for the year
  ```

- [ ] **Step 1: Write the failing tests.**
  - `daysPerWeek`: weeks with Mon/Wed/Fri rows for placement p in the week of 2026-11-16 and a field-trip week after it → 3; no week with rows → `schoolDays` (4); a week with a day off is skipped in favour of the earlier full week.
  - `touchesMonth`: mondays `['2026-11-23','2026-11-30','2026-12-07']`, span start 1 weeks 1 (week of 30 Nov, which has Dec 1–4) with December → true; start 0 weeks 1 (23 Nov) → false; start 2.5 weeks 0.5 → true (fractions round out to whole weeks touched).
  - `monthCards` with one book (two units, drawn [1,1] from start 1 of the mondays above; dpw 5; no linked rows): both live, N = 5, n = 0; order follows plan order; a third unit drawn after the month → `state: 'next'`.
  - carry-over: unit u1 has linked rows on 3 November days → `n: 3, N: 5, carryOver: 2`; with 5 November days → `state: 'placed'`, carryOver 0.
  - n counts distinct days, not rows (two rows on one day → 1).
  - a book with no pacing rows → `cards: []`, `notOnPlan` = its unit count; a book with 2 of 10 units on the plan → `notOnPlan: 8`.
  - N never below 1 (weeks 0.5 × dpw 1 → 1).
- [ ] **Step 2:** `npx vitest run src/lib/__tests__/monthPanel.test.ts` — FAIL.
- [ ] **Step 3: Implement.** Live = `touchesMonth`; next = starts after the month; a unit whose span ended before the month and has n < N stays live (not finished). placed = n ≥ N. Within a book: live, then next, then placed.
- [ ] **Step 4:** PASS; full suite once.
- [ ] **Step 5: Commit** `git add src/lib/monthPanel.ts src/lib/__tests__/monthPanel.test.ts && git commit -m "Lesson Plans: cards for the month from the class's drawn plan (due, coming next, placed, days left)"`

### Task 2: Shared class-drift hook

**Files:**
- Create: `src/components/curriculum-planner/useClassDrift.ts`
- Modify: `src/components/curriculum-planner/ClassPlanView.tsx` (the away/hol/weeks memos ~L160–190, the drift load ~L203–228, `anchors` memo, `anchorOf` ~L300, `drawnOn`/`drawnOf` ~L310–321)

**Interfaces:**
- Produces:
  ```ts
  export interface ClassDrift {
    yw: YearWeeks; weeks: Week[]; hol: Record<number, Hol>; live: boolean; tapsMissing: boolean
    anchors: Map<string, Anchor>
    drawnOf: (pl: CurriculumPlacement) => { start: number; weeks: number[]; reviews: number[]; cut?: boolean }
    teachingWeekMondays: (grade: number) => string[]   // Monday of each teaching week in order, holiday columns skipped
    reload: () => void                                 // re-fetch linked rows and taps
  }
  export function useClassDrift(p: Planner, cls: string, year: string, opts?: { draft?: { id: string; weeks: number[] } | null }): ClassDrift
  ```
- Behaviour of Class plans is unchanged; the drag draft still feeds `drawnOf` through `opts.draft`.

- [ ] **Step 1:** Move the code into the hook (hooks order: it is called above ClassPlanView's early returns, as the moved code was). `Hol` type moves with it (exported).
- [ ] **Step 2:** ClassPlanView uses the hook; delete the moved code; `anchorOf`/`drawnOn` consumers unchanged.
- [ ] **Step 3: Verify** with the three Global Constraints commands; `npx vitest run` unchanged.
- [ ] **Step 4: Commit** `git add src/components/curriculum-planner/useClassDrift.ts src/components/curriculum-planner/ClassPlanView.tsx && git commit -m "Class plans: the year's weeks, holidays, anchors and drawn lines move into useClassDrift for Lesson Plans to share"`

### Task 3: Own units and remembered lines (data)

**Files:**
- Modify: `src/lib/curriculumPlacementsData.ts`
- Test: `src/lib/__tests__/curriculumPlacementsData.test.ts` (create; mock `@/lib/supabase`, `@/lib/activity` as `classApproval.test.ts` does)

**Interfaces:**
- Consumes: `addOwnBook`, `addPacing` (same file); `saveUnit`, `saveObjective` from `@/lib/curriculumData`; `termDates` from `@/lib/curriculumPacing`.
- Produces:
  ```ts
  export const MY_UNITS = 'My units'
  export async function addOwnUnit(d: { name: string; weeks: number; lines: string[] }, at: { english_class: string; grade: number; academic_year: string; monthFirst: string }, teacherId: string, planner: { placements: CurriculumPlacement[]; books: CurriculumBook[]; series: CurriculumSeries[]; pacing: CurriculumPacing[]; units: CurriculumUnit[]; semesters: SemesterLike[] }): Promise<{ unitId: string | null; placementId: string | null; error: string | null }>
  // finds the class+grade+year master placement whose book is titled MY_UNITS (any series); if none, addOwnBook({ title: MY_UNITS, kind: 'Other', term, parts: name }) then sets the new unit's default_weeks; else saveUnit(null, bookId, { title: name, default_weeks: weeks, … }, after last) and addPacing(placementId, unit, last sort_order). Lines → saveObjective each. Errors from the book/unit/pacing steps are returned; objective errors are not.
  export async function rememberLine(unitId: string, text: string, existing: { text: string }[], label: string): Promise<void>   // saveObjective unless an existing line equals it (norm from planLinks); never throws
  ```

- [ ] **Step 1: Tests** (mocked supabase): first own unit creates the book via addOwnBook with `term` = 'fall' for a month in the fall half (termDates) and 'year' when neither half has dates; a second own unit calls saveUnit + addPacing on the existing book and no addOwnBook; `rememberLine` skips an existing equal line (case/space-insensitive) and swallows a failing save.
- [ ] **Step 2:** FAIL → implement → PASS; full suite.
- [ ] **Step 3: Commit** `git add src/lib/curriculumPlacementsData.ts src/lib/__tests__/curriculumPlacementsData.test.ts && git commit -m "Own units: add a unit to the class's My units book; remember a written Students will line"`

### Task 4: The panel, drag and drop, the pop-up, undo

**Files:**
- Create: `src/components/lessons/MonthPanel.tsx`, `src/components/lessons/DropPopup.tsx`
- Modify: `src/components/lessons/LessonPlanView.tsx` (layout: the month grid gets the panel beside it; the day cell gets a drop target and the × on panel-added rows; a new `addUnitRow` path; the print CSS), `src/lib/planLinks.ts` (one pure helper)

**Interfaces:**
- Consumes: Task 1 `monthCards`, `daysPerWeek`; Task 2 `useClassDrift`; Task 3 `rememberLine`; `linkedRow`, `addObjective` from planLinks; `fetchLinked`; `loadAwayDays`; `useScheduleRules`/`noClassOn`; `writeDays` (existing); `showToast(message, { action })`.
- Produces in planLinks:
  ```ts
  export function withUnitRow(day: PlanDay, book: ClassBook, unit: BookUnit, lines: string[]): PlanDay   // appends linkedRow(empty, book, unit) and folds each line into day.objective with addObjective; existing rows untouched (same references)
  ```
- `MonthPanel` props: `{ groups: BookGroup[]; month: string; open: boolean; onToggle(); picking: Card | null; onPick(card | null); onDragStart(card); onAddOwn(): void; showPlaced: boolean; onShowPlaced(v) }`.
- `DropPopup` props: `{ card: Card; date: string; onAdd(lines: string[]); onCancel() }` (first bank line pre-ticked; Enter adds; Esc cancels; anchored beside the day, centred under 900px).

- [ ] **Step 1: Test** `withUnitRow`: appends to a day with two typed rows, the first two rows are the same objects; objective 'read a map' + lines ['x','y'] → 'read a map; x; y'; empty day → one row, objective 'x'.
- [ ] **Step 2: Load.** In LessonPlanView: `useClassDrift(p, selectedClass, year)` (year from `yearFor` as useClassBooks does; the planner from `useClassBooks`' `usePlanner` — expose it or call `usePlanner(true)` once and pass it to both), the class+grade's linked rows for the year (`fetchLinked`), the month's away days per grade (already loaded for the grid? reuse if so, else `loadAwayDays`), and `useScheduleRules`. Build `groups = monthCards(...)` with `dpw` from `daysPerWeek` over the loaded weeks. Hooks above early returns.
- [ ] **Step 3: Panel.** Render `MonthPanel` beside the grid (a column ≈ 250px; hidden on print; folded by the Global Constraints rule). Cards draggable (HTML5 drag with the card id) and click-to-place (clicking a card sets `picking`; days then take a click; Esc or clicking the card again clears). Days off hatched (`dayOff(date)` = away day for the grade or `noClassOn`), refusing drop and click.
- [ ] **Step 4: Drop → pop-up → add.** Drop or click on a day opens `DropPopup`; Add calls `addUnitRow(date, card, lines)`: `withUnitRow` on the day's current content, then `writeDays` for that one day; on success update state, `rememberLine` for a written line, show the toast with **Undo**; Undo restores the day's previous content through `writeDays` (same stale check). Conflict → the existing not-saved toast, nothing else changes.
- [ ] **Step 5: ×** (on hover) on rows the panel added in this session (their date + index kept in state; after a reload a row is edited the usual way): it removes that row only, objective untouched, through `writeDays`, and the card's n steps back.
- [ ] **Step 6: Verify** with the three Global Constraints commands.
- [ ] **Step 7: Commit** `git add -A src/components/lessons src/lib/planLinks.ts src/lib/__tests__ && git commit -m "Lesson Plans: the Due this month panel; drag or click a unit onto a day, pick its Students will lines, undo"`

### Task 5: + My own unit

**Files:**
- Modify: `src/components/lessons/MonthPanel.tsx` (the form at the foot), `src/components/lessons/LessonPlanView.tsx` (the save handler)

**Interfaces:**
- Consumes: Task 3 `addOwnUnit`; `p.reload()` from the planner so the new unit appears as a card.

- [ ] **Step 1:** The foot shows **+ My own unit**; clicking it opens the form (Unit name; How long as a select of ½, 1, 1½, 2, 3, 4 weeks, default 1; Students will… textarea; Add / Cancel). Add → `addOwnUnit` with the shown class, grade, year and `monthFirst`; on success `p.reload()` and the group "My units" shows the card (live if its drawn span touches the month, else next); errors via `showToast`.
- [ ] **Step 2: Verify** with the three commands.
- [ ] **Step 3: Commit** `git add src/components/lessons/MonthPanel.tsx src/components/lessons/LessonPlanView.tsx && git commit -m "Lesson Plans: + My own unit adds a teacher's unit to the class's My units book, right from the panel"`
