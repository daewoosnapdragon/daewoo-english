# Class plans as a direction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Class plans work in whole weeks labelled Week 1, 2…, every bar (Into Reading modules too) drags, and each book's plan slides to start from where the class really is: Lesson Plans' linked rows, or a "We're on this now" tap.

**Architecture:** Pure helpers in a new `src/lib/classDrift.ts` (find each book's anchor, re-anchor a book's drawn weeks, week labels, module stretch) plus an optional `step` on the existing drag helpers in `src/lib/yearPlan.ts`. Thin storage for taps in `src/lib/classDriftData.ts` with one new table. `ClassPlanView.tsx` draws from anchored weeks and drags in whole weeks; `UnitPanel.tsx` gets the tap.

**Tech Stack:** Next.js / React / TypeScript, Supabase JS, vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-class-plans-drift-design.md`

## Global Constraints

- Whole weeks: unit and module drags snap to 1 week; Into Reading stories inside a module may be half weeks (min 0.5 per story). Stored half-week lengths are never rewritten unless that bar is dragged.
- Week labels: "Week N" per term, restarting at 1 for fall; holiday weeks and weeks before the curriculum start date get no number; the Monday's date in the `title`. Korean "N주차".
- The slide is drawn, never saved on view. A drag saves the dragged placement's drawn lengths through the existing `save` / `changedWeeks` path.
- Anchor from Lesson Plans: the furthest unit in the placement's plan order (pacing `sort_order`) that has a linked row; its earliest linked date's Monday. Only rows dated on or before today + 42 days. Rows match a placement by `placement_id` when it is one of the shown class's placements, else by `unit_id` among that grade's placements for the year.
- Tap vs plans: plan rows dated in or before the tap's week (date < tap Monday + 7 days) are ignored; if plan rows after it give an anchor, that wins; else the tap.
- Re-anchoring: the anchor unit starts at the anchor week; units after keep their lengths; the unit before stretches or shrinks to meet; earlier units that would run past the anchor are cut at it (drawn length may reach 0 and is then not drawn). Review weeks keep their length.
- Follow-on: a re-anchored book's span is its drawn end; books after it on the line follow from there; past-term books show the existing red overflow.
- The anchor bar's start cannot be slid (its bar has no slide drag); its end line and later units drag as usual.
- No counters, predictions, ghosts or red for drift. The panel note is grey: "From Lesson Plans · week of 14 Dec" / "Set by Kyla · 29 Nov".
- Tap and Clear only where `canEdit` (as Class plans today). Table missing: the tap area shows `partNeedsUpdate` ({ en: 'Marking where the class is', ko: '진도 표시' }, { en: 'class plan anchors', ko: '진도 표시' }); the automatic slide still works.
- SQL is given to Kyla inline in chat by the controller at the end, never as a path.
- Verify: `npx vitest run`; `rm -f tsconfig.tsbuildinfo && npx tsc --noEmit -p . | grep -E "classDrift|yearPlan|ClassPlanView|UnitPanel"` prints nothing; `NEXT_PUBLIC_SUPABASE_URL=https://placeholder.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=placeholder npx next build` compiles.

## Review Focus

1. A linked row for a unit no longer on the plan (taken off): ignored, never crashes or anchors.
2. A teacher reviews an earlier unit after a later one: the anchor stays on the later unit.
3. The anchor is the book's first unit, or earlier than the book's planned start: the book starts at the anchor week; nothing before it.
4. The year shown is not the current year (planning 2027–2028 in 2026): no rows, no taps, plan drawn as saved.
5. Dragging any bar while a book is re-anchored: the drag starts from what is drawn, so nothing jumps on pointer-down.

---

### Task 1: Drift helpers (pure)

**Files:**
- Create: `src/lib/classDrift.ts`
- Modify: `src/lib/yearPlan.ts` (`spreadEvenly`, `moveBoundary`, `moveUnits` gain `step = 0.5`)
- Test: `src/lib/__tests__/classDrift.test.ts`, `src/lib/__tests__/yearPlan.test.ts`

**Interfaces:**
- Consumes: `LinkedDay` from `@/lib/lessonSync`; `CurriculumPacing`, `CurriculumPlacement`, `mondayOf`, `addDays` from `@/lib/curriculumPacing`.
- Produces:
  ```ts
  // yearPlan.ts — existing behaviour unchanged when step is omitted
  export function spreadEvenly(total: number, k: number, step?: number): number[]
  export function moveBoundary(weeks: number[], k: number, delta: number, step?: number): number[]   // min length = step
  export function moveUnits(weeks: number[], from: number, to: number, delta: number, step?: number): number[]
  // classDrift.ts
  export interface ClassTap { placement_id: string; unit_id: string; week_monday: string; set_by_name: string; set_at: string }
  export interface Anchor { unitId: string; monday: string; source: 'plans' | 'tap'; setByName?: string; setAt?: string }
  export function findAnchors(input: { linked: { grade: number; days: LinkedDay[] }[]; taps: ClassTap[]; placements: CurriculumPlacement[]; pacing: CurriculumPacing[]; today: string }): Map<string, Anchor>
  export function anchoredWeeks(start: number, weeks: number[], reviews: number[], anchorIndex: number, anchorStart: number): { start: number; weeks: number[] }
  export function weekLabels(cols: { half: 'spring' | 'fall'; teaching: boolean }[]): (number | null)[]
  export function stretchModule(weeks: number[], from: number, to: number, delta: number): number[]   // module total snaps to whole weeks (min 1), spread over its stories in half weeks
  ```

- [ ] **Step 1: Write the failing tests.**
  - `yearPlan`: with `step = 1`, `moveBoundary([2,2,2], 0, 0.6, 1)` → `[3,2,2]`; `moveBoundary([2,2], 0, -5, 1)` → `[1,2]`; `moveUnits([2,2,2], 1, 1, 1, 1)` → `[3,2,1]`; `spreadEvenly(5, 2, 1)` → `[2,3]` (whole weeks, sum 5). Existing tests unchanged.
  - `findAnchors`:
    - furthest unit by plan order wins: links to u3 (12 Jan) and u1 (19 Jan) → u3, Monday of 12 Jan, source 'plans'.
    - earliest date of that unit: u3 linked 14 Jan and 21 Jan → Monday of 14 Jan.
    - a linked unit not on the plan is ignored; a row dated after today + 42 days is ignored.
    - match by `placement_id` when it is one of `placements`; else by `unit_id` within the same grade's placements; other grades never match.
    - tap only → source 'tap' with setByName/setAt; tap + plan rows all dated before tap Monday + 7 → tap; plan row after the tap's week → 'plans'.
    - no rows, no taps → empty map.
  - `anchoredWeeks` (start 0, weeks `[2,2,2,2]`, reviews `[0,0,0,0]`):
    - behind: anchor index 2 at 6 → `{ start: 0, weeks: [2,4,2,2] }`.
    - ahead: anchor index 2 at 3 → `[2,1,2,2]`; anchor index 2 at 1 → `[1,0,2,2]` (cut at the anchor).
    - first unit: anchor index 0 at 5 → `{ start: 5, weeks: [2,2,2,2] }`.
    - before the book's start: start 4, anchor index 1 at 2 → `{ start: 2, weeks: [0,2,2,2] }`.
    - review weeks keep their length: reviews `[1,0,0,0]`, anchor index 1 at 5 → `[4,2,2,2]` (2 + 1 review + … reaches 5 via weeks[0] = 4).
  - `weekLabels`: spring teaching, spring holiday, spring teaching, fall teaching, fall not-teaching, fall teaching → `[1, null, 2, 1, null, 2]`.
  - `stretchModule([1,1,1,2], 0, 2, 1)` → stories 0..2 share 4 weeks in halves (`[1,1.5,1.5]`, as spreadEvenly(4, 3)), last unchanged; shrinking below 1 week total clamps to 1.
- [ ] **Step 2:** `npx vitest run src/lib/__tests__/classDrift.test.ts src/lib/__tests__/yearPlan.test.ts` — FAIL.
- [ ] **Step 3: Implement.** `anchoredWeeks`: the anchor's planned start is `start + Σweeks[0..a) + Σreviews[0..a)`; when the anchor is earlier than `start`, the book starts at the anchor and every earlier unit is 0; otherwise fill the space `[start, anchorStart)` minus earlier review weeks with the earlier units in order at their own lengths, the last one taking what is left (stretched, shrunk or 0) and any after it 0.
- [ ] **Step 4:** same command — PASS; full suite once.
- [ ] **Step 5: Commit** `git add src/lib/classDrift.ts src/lib/yearPlan.ts src/lib/__tests__/classDrift.test.ts src/lib/__tests__/yearPlan.test.ts && git commit -m "Class plans drift: anchors from lesson plans and taps, re-anchored weeks, week labels, whole-week drags"`

### Task 2: Tap storage

**Files:**
- Create: `src/lib/classDriftData.ts`, `supabase/migration-curriculum-class-anchors.sql`

**Interfaces:**
- Consumes: `ClassTap` (Task 1); `supabase`, `logActivity` as in `src/lib/classApproval.ts` (copy its missing-table detection: codes `42P01`, `PGRST205`, or the table name with "does not exist|could not find").
- Produces:
  ```ts
  export async function fetchTaps(placementIds: string[]): Promise<{ data: ClassTap[]; missing: boolean; error: string | null }>
  export async function setTap(placementId: string, unitId: string, weekMonday: string, by: { id: string; name: string }, label: string): Promise<string | null>  // upsert on placement_id
  export async function clearTap(placementId: string, label: string): Promise<string | null>
  ```

- [ ] **Step 1:** Write the migration ("Safe to run again", header in the style of `supabase/migration-curriculum-class-approvals.sql`):
  ```sql
  CREATE TABLE IF NOT EXISTS curriculum_class_anchors (
    placement_id UUID PRIMARY KEY REFERENCES curriculum_placements(id) ON DELETE CASCADE,
    unit_id UUID NOT NULL,
    week_monday DATE NOT NULL,
    set_by UUID REFERENCES teachers(id) ON DELETE SET NULL,
    set_by_name TEXT NOT NULL DEFAULT '',
    set_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  ALTER TABLE curriculum_class_anchors ENABLE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS "curriculum_class_anchors_all" ON curriculum_class_anchors;
  CREATE POLICY "curriculum_class_anchors_all" ON curriculum_class_anchors FOR ALL USING (true) WITH CHECK (true);
  ```
- [ ] **Step 2:** Implement the three functions. `fetchTaps([])` returns `{ data: [], missing: false, error: null }` without a request. `setTap` sets `set_at: new Date().toISOString()`; logs `We're on ${label}`; `clearTap` logs `Cleared where the class is: ${label}` (`logActivity('edited', …, { path: '/curriculum' })`). A missing table returns "Marking where the class is needs a database update: run supabase/migration-curriculum-class-anchors.sql." from set/clear.
- [ ] **Step 3: Verify** with the tsc grep and full vitest.
- [ ] **Step 4: Commit** `git add src/lib/classDriftData.ts supabase/migration-curriculum-class-anchors.sql && git commit -m "Class plans: store a We're on this now tap per book"`

### Task 3: Class plans draws from where the class is, in whole weeks

**Files:**
- Modify: `src/components/curriculum-planner/ClassPlanView.tsx` (drag effect ~285–320, `weeksOf`/`spanOf`/`startsOn` ~247–260, header week labels ~600–610, anthology drag guards ~445 and ~490, the `UnitPanel` call ~692)

**Interfaces:**
- Consumes: Task 1's functions; Task 2's `fetchTaps`; `fetchLinked(cls, grade, from, to)` from `@/lib/lessonSyncData`.
- Produces for Task 4: `UnitPanel` receives `anchor?: Anchor`, `tapsMissing: boolean`, and `onTapsChanged: () => void` (re-fetch taps).

- [ ] **Step 1: Load.** In an effect keyed on the class, year and a tick (hooks above the early returns): `fetchLinked` for each grade 1–5 over the year's first to last Monday (from the year's weeks), and `fetchTaps` for the class's master placements of the year; ignore stale replies. `today` = local date `YYYY-MM-DD`.
- [ ] **Step 2: Draw.** `anchors = findAnchors(...)`. For a placement with an anchor whose unit is in its rows: the anchor's teaching-week start comes from the anchor Monday's year column (`teachingAtColumn(col - 1, hol.cols, N)`, the same column mapping the header uses); `anchoredWeeks(startOf-before-anchoring, weeks, reviews, index, anchorStart)` gives the drawn `{ start, weeks }`. Use the drawn weeks for bars, for `spanOf` (so follow-on books move) and as `w0` when a drag starts. Draws with weeks of 0 are skipped. An anchor in a year that is not shown, or for a unit not on the plan, changes nothing.
- [ ] **Step 3: Drag.** Pass `step = 1` to `moveUnits`, `moveBoundary`, `spreadEvenly` for books that are not anthologies. Remove the `!anthology` guards: for an anthology, a module bar slides with `moveUnits(w0, from, to, dt, 1)` over the module's story range, and the line after a module stretches with `stretchModule`. The anchor unit's bar (or the module containing the anchor story) has no slide drag. Saves go through the existing `save`.
- [ ] **Step 4: Labels.** Header columns show `weekLabels` numbers as "Week N" / "N주차" (short "W N" when the column is narrow, as the current date labels shrink), title = Monday's date; holiday and pre-start columns empty.
- [ ] **Step 5:** Pass `anchor`, `tapsMissing`, `onTapsChanged` to `UnitPanel` (Task 4 uses them; until then they are unused props typed in UnitPanel's Props).
- [ ] **Step 6: Verify** with the three Global Constraints commands.
- [ ] **Step 7: Commit** `git add src/components/curriculum-planner/ClassPlanView.tsx src/components/curriculum-planner/UnitPanel.tsx && git commit -m "Class plans: whole weeks labelled Week 1, 2…, Into Reading modules drag, books slide from where the class is"`

### Task 4: We're on this now

**Files:**
- Modify: `src/components/curriculum-planner/UnitPanel.tsx`

**Interfaces:**
- Consumes: `setTap`, `clearTap` (Task 2); `anchor`, `tapsMissing`, `onTapsChanged` (Task 3); `useApp()` `currentTeacher`.

- [ ] **Step 1:** For `canEdit`, a button **We're on this now** / **지금 이 단원** in the unit panel and the module panel (module: the module's first story). It calls `setTap(pl.id, unitId, mondayOf(today), { id, name }, label)` then `onTapsChanged()`. Errors via `fail`.
- [ ] **Step 2:** When this panel's unit (or a story in this module) is the anchor: grey note "From Lesson Plans · week of {d Mon}" or "Set by {name} · {d Mon}" (Korean forms), and for a tap a **Clear** / **지우기** link calling `clearTap` then `onTapsChanged()`.
- [ ] **Step 3:** `tapsMissing` and `canEdit`: show the Global Constraints `partNeedsUpdate` note instead of the button.
- [ ] **Step 4: Verify** with the three commands.
- [ ] **Step 5: Commit** `git add src/components/curriculum-planner/UnitPanel.tsx && git commit -m "Class plans: We're on this now in the unit panel, with where the slide came from and Clear"`
