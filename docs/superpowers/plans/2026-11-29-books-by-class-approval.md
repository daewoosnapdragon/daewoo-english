# Books by class: open editing, conflict flags, approval Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every teacher can edit Books by class; chips that clash with neighbouring classes or last year carry an amber flag with reasons; Kyla approves each class's row, and any change to that row's books shows "Changed since approved" with what changed.

**Architecture:** Two pure, unit-tested modules: `src/lib/classConflicts.ts` (flags from placements + the ladder) and `src/lib/classApproval.ts` (snapshot, difference lines, plus thin Supabase read/write). The UI wires them into `PlacementsView.tsx` (chips, class column) and `BookLadderModal.tsx` (reasons for picks); `CurriculumView.tsx` stops hiding the tab. One new table, `curriculum_class_approvals`.

**Tech Stack:** Next.js / React / TypeScript, Supabase JS, Tailwind classes as in `PlacementsView.tsx`, vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-books-by-class-open-conflicts-approval-design.md`

## Global Constraints

- Neighbours: `neighbours(cls)` from `src/lib/bookLadder.ts` (order Lily, Camellia, Daisy, Sunflower, Marigold, Snapdragon; `below` = easier class, `above` = harder), same grade, same academic year, master placements only (`is_master`).
- Shared on purpose, never "same book": series named `Hand in Hand`, `Super Phonics`, `Science of Reading` (case-insensitive).
- Anthology (series `kind === 'anthology'`, i.e. Into Reading): same book is fine; flag only overlapping modules. No modules on either side: no flag.
- Same-book and same-modules flags need overlapping terms: spring–spring, fall–fall, `year` overlaps both.
- Harder / easier / backwards compare the hardest book per ladder track over the whole year (ignore terms), by rung index from `ResolvedLadder.bookRung` (keys `${trackId}:${index}`). Different tracks, books not on a ladder, a neighbour with nothing on that track, or no neighbour: no comparison. G1: no backwards check.
- Flags are amber (`text-warn` / `border-warn`), never red, never block a save.
- Approve shows only for `canSeeAdminJobs(currentTeacher)` (`src/lib/adminAuth.ts`). Everyone sees the approval state.
- One approval per (english_class, academic_year); "Approve anyway?" via `confirmDialog` when any chip in the row has a flag.
- Snapshot items: `{ grade, book_id, term, modules: string[], name }`; equality by grade, book_id, term and modules (not name). Pacing weeks are not in it.
- Copy (verbatim): "✓ Approved · {name} · {date}", "Changed since approved", "Approve", "Approve anyway?", "Unapprove". Korean forms for every label (`ko ? … : …`).
- SQL is given to Kyla inline in chat by the controller at the end, never as a path.
- Verify: `npx vitest run`, `rm -f tsconfig.tsbuildinfo && npx tsc --noEmit -p . | grep -E "classConflicts|classApproval|curriculumPacing|PlacementsView|BookLadderModal|CurriculumView"` (prints nothing; other files have older errors), `NEXT_PUBLIC_SUPABASE_URL=https://placeholder.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=placeholder npx next build`.

## Review Focus

1. The approvals table not created yet: Books by class works exactly as before; the class column shows the `partNeedsUpdate` note for approval only to `canSeeAdminJobs` accounts, nothing to others.
2. Lily and Snapdragon rows: one neighbour only; no crash, no comparison with a missing side.
3. A placement whose book has no series, is retired, or is not on any ladder: no harder/easier/backwards flag, and no crash.
4. The same book placed twice in one grade (spring and fall): the snapshot keeps both, and moving one's term reads as a term change, not add+remove of the wrong one.
5. The year picker changed: approvals reload for the new year; an approval from another year never shows.

---

### Task 1: Conflict flags (pure)

**Files:**
- Create: `src/lib/classConflicts.ts`
- Modify: `src/lib/curriculumPacing.ts` (add `planModuleKeys`; make `planModules` use it)
- Test: `src/lib/__tests__/classConflicts.test.ts`, `src/lib/__tests__/curriculumPacing.test.ts`

**Interfaces:**
- Consumes: `resolveLadders`, `neighbours`, `ResolvedLadder` from `@/lib/bookLadder`; `lastYearFor` from `@/lib/yearPlan`; `CurriculumPlacement`, `CurriculumPacing`, `Term` from `@/lib/curriculumPacing`; `CurriculumBook`, `CurriculumSeries` from `@/lib/curriculumCore`.
- Produces:
  ```ts
  // curriculumPacing.ts
  export function planModuleKeys(rows: CurriculumPacing[], units: Pick<CurriculumUnit, 'id' | 'title'>[]): string[] // master rows' modules, sorted by number: ['M1','M3','M4']
  // classConflicts.ts
  export type ConflictKind = 'same-book' | 'same-modules' | 'harder-than-above' | 'easier-than-below' | 'backwards'
  export interface Conflict { kind: ConflictKind; otherClass: string | null; otherBookId: string; modules?: string[] }
  export interface ConflictInput {
    placements: CurriculumPlacement[]; year: string; prevYear: string
    books: CurriculumBook[]; series: CurriculumSeries[]
    modulesOf: (pl: CurriculumPlacement) => string[]   // module keys for an anthology placement, [] otherwise
  }
  export function findConflicts(input: ConflictInput): Map<string, Conflict[]>   // placement id → its flags
  export function conflictText(c: Conflict, grade: number, bookName: (bookId: string) => string, ko: boolean): string
  ```

- [ ] **Step 1: Write the failing tests.** Factories as in `bookLadder.test.ts` (series Easy Reading, Rich Reading, Into Reading (kind 'anthology'), Super Phonics, Science of Reading, Hand in Hand; placements with class, grade, year, term, is_master). Tests:
  - `planModuleKeys` → `['M1','M3','M4']` for rows on M4, M1, M3, M3; ignores teacher rows and units with no module.
  - same book: Camellia G3 and Daisy G3 both Rich Reading Basic 2, spring/spring → each placement has `{ kind: 'same-book', otherClass: <the other> }`; spring vs fall → none; spring vs year → flagged.
  - shared series: both on Hand in Hand 2 (or Super Phonics 3, Science of Reading 4) → no same-book flag.
  - Into Reading: same book, modules M1–M5 vs M6–M10 → none; M1–M5 vs M4–M8 → `same-modules` with `modules: ['M4','M5']`; one side no modules → none.
  - harder than above: Camellia G3 Rich Reading Basic 3, Daisy G3 Basic 2 → Camellia's placement `harder-than-above` (otherClass Daisy, otherBookId Basic 2), Daisy's `easier-than-below` (otherClass Camellia). Equal rung → none.
  - hardest per track: Camellia G3 has Basic 1 (spring) and Basic 3 (fall), Daisy G3 Basic 2 → flag lands on Camellia's Basic 3 placement only.
  - cross-track: Camellia G3 Super Phonics 5, Daisy G3 Science of Reading 1 → no flag.
  - edges: Lily G3 alone, Snapdragon G3 alone → no flags, no throw.
  - not on a ladder / retired / no series: no harder/easier/backwards flag, no throw.
  - backwards: Camellia G2 last year Rich Reading Basic 3, Camellia G3 this year Basic 2 → `backwards` (otherClass null, otherBookId Basic 3). Camellia G1 vs last year's G1 → nothing.
  - other years and non-master placements are ignored.
  - `conflictText` English: same-book → "Same book as Daisy G3"; same-modules → "Same modules as Daisy G3: M4–M5"; harder-than-above → "Harder than Daisy G3: Rich Reading Basic 2"; easier-than-below → "Easier than Camellia G3: Rich Reading Basic 3"; backwards → "Easier than last year: Rich Reading Basic 3". Korean returns a non-empty different string.
- [ ] **Step 2:** `npx vitest run src/lib/__tests__/classConflicts.test.ts src/lib/__tests__/curriculumPacing.test.ts` — FAIL (missing exports).
- [ ] **Step 3: Implement.** `planModules` keeps its output; build it on `planModuleKeys`. In `findConflicts`, resolve ladders once; group this year's master placements by (class, grade); "hardest per track" = max rung index per track id among a group's placements (ties: either placement — pick the later term). Ranges in `conflictText` reuse the planModules range style ("M4–M5").
- [ ] **Step 4:** same command — PASS. Run full `npx vitest run` once.
- [ ] **Step 5: Commit** `git add src/lib/classConflicts.ts src/lib/curriculumPacing.ts src/lib/__tests__/classConflicts.test.ts src/lib/__tests__/curriculumPacing.test.ts && git commit -m "Books by class conflicts: same book, same Into Reading modules, out of order with the classes either side, easier than last year"`

### Task 2: Approval snapshot, difference lines, storage

**Files:**
- Create: `src/lib/classApproval.ts`, `supabase/migration-curriculum-class-approvals.sql`
- Test: `src/lib/__tests__/classApproval.test.ts`

**Interfaces:**
- Consumes: `planModuleKeys` (Task 1); `logActivity` from `@/lib/activity`; `supabase` from `@/lib/supabase` (as in `curriculumPlacementsData.ts`).
- Produces:
  ```ts
  export interface SnapshotItem { grade: number; book_id: string; term: Term; modules: string[]; name: string }
  export interface ClassApproval { id: string; english_class: string; academic_year: string; snapshot: SnapshotItem[]; approved_by: string | null; approved_by_name: string; approved_at: string }
  export function classSnapshot(cls: string, year: string, placements: CurriculumPlacement[], modulesOf: (pl: CurriculumPlacement) => string[], nameOf: (bookId: string) => string): SnapshotItem[] // sorted by grade, name, term
  export function snapshotDiff(saved: SnapshotItem[], now: SnapshotItem[], ko: boolean): string[] // [] when equal
  export async function fetchApprovals(year: string): Promise<{ data: ClassApproval[]; missing: boolean; error: string | null }>
  export async function approveClass(cls: string, year: string, snapshot: SnapshotItem[], by: { id: string; name: string }): Promise<string | null>
  export async function unapproveClass(cls: string, year: string): Promise<string | null>
  ```

- [ ] **Step 1: Write the failing tests** for the pure parts:
  - `classSnapshot` takes only that class, that year, master placements; includes every grade's books; sorted grade then name then term; modules from `modulesOf`.
  - `snapshotDiff` equal (names differ only) → `[]`.
  - added → `"G3: + Rich Reading Basic 3 (spring)"`; removed → `"G3: − Rich Reading Basic 2 (spring)"`.
  - term change of one book → `"G2: Hand in Hand 2 spring → year"`; the same book in spring and fall in one grade, fall moved to year → exactly one term line for that copy.
  - modules → `"G1: Into Reading 1 modules M1–M8 → M1–M10"`; modules none → some reads `"(none) → M1–M5"`.
  - lines sorted by grade; Korean (`ko: true`) returns non-empty lines.
- [ ] **Step 2:** run `npx vitest run src/lib/__tests__/classApproval.test.ts` — FAIL.
- [ ] **Step 3: Implement.** Matching in `snapshotDiff`: first pair items with equal grade+book_id+term; then pair leftovers with equal grade+book_id as term changes; remaining are adds/removes; paired items with different modules give a modules line. Data functions: table `curriculum_class_approvals`; `fetchApprovals` returns `missing: true` when the error code is `42P01` or `PGRST205`, or the message matches `/curriculum_class_approvals/` with "does not exist|could not find"; `approveClass` upserts on `english_class,academic_year` with `approved_at: new Date().toISOString()` and logs `logActivity('edited', \`Approved ${cls} ${year}\`, { path: '/curriculum' })`; `unapproveClass` deletes and logs "Unapproved …". Migration (header comment in the style of `supabase/migration-admin-jobs.sql`, "Safe to run again"):
  ```sql
  CREATE TABLE IF NOT EXISTS curriculum_class_approvals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    english_class TEXT NOT NULL,
    academic_year TEXT NOT NULL,
    snapshot JSONB NOT NULL DEFAULT '[]',
    approved_by UUID REFERENCES teachers(id) ON DELETE SET NULL,
    approved_by_name TEXT NOT NULL DEFAULT '',
    approved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (english_class, academic_year)
  );
  ALTER TABLE curriculum_class_approvals ENABLE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS "curriculum_class_approvals_all" ON curriculum_class_approvals;
  CREATE POLICY "curriculum_class_approvals_all" ON curriculum_class_approvals FOR ALL USING (true) WITH CHECK (true);
  ```
- [ ] **Step 4:** same test command — PASS; full suite once.
- [ ] **Step 5: Commit** `git add src/lib/classApproval.ts src/lib/__tests__/classApproval.test.ts supabase/migration-curriculum-class-approvals.sql && git commit -m "Class approval: snapshot of a class's books, what changed since, and the approvals table"`

### Task 3: Open the tab, flags on chips and in the pop-up

**Files:**
- Modify: `src/components/curriculum-planner/CurriculumView.tsx` (lines ~40–55: the `books` tab and `shown`), `src/components/curriculum-planner/PlacementsView.tsx` (chip, header comment), `src/components/curriculum-planner/BookLadderModal.tsx` (picked chips)

**Interfaces:**
- Consumes: `findConflicts`, `conflictText`, `planModuleKeys` (Task 1).
- Produces: in `PlacementsView`, `const flags: Map<string, Conflict[]>` computed once per render from this year's placements (Task 4 reads it to decide "Approve anyway?").

- [ ] **Step 1:** `CurriculumView.tsx`: the Books by class tab is shown to everyone and `shown` no longer falls back to `plans` for non-managers. Leave `canManage` where the Bookshelf uses it.
- [ ] **Step 2:** `PlacementsView.tsx`: compute `flags` with `modulesOf = pl => anthology ? planModuleKeys(p.pacing.filter(r => r.placement_id === pl.id), p.units) : []`. A flagged chip gets an amber left mark or small "!" badge (`text-warn`) and `border-warn`; its `title` appends each `conflictText` on its own line. Update the file's header comment: everyone edits; chips flag clashes.
- [ ] **Step 3:** `BookLadderModal.tsx`: for each picked book, run `findConflicts` over `p.placements` plus a stand-in placement for the pick (`id: 'pick:' + bookId`, this class/grade/year/term, `is_master: true`, modules = the chosen module keys) and list its reasons under the chip in `text-warn` small text. They do not disable Assign.
- [ ] **Step 4: Verify** with the three Global Constraints commands.
- [ ] **Step 5: Commit** `git add -A src/components/curriculum-planner && git commit -m "Books by class: open to every teacher; chips and the ladder pop-up flag clashes with the classes either side and last year"`

### Task 4: Approve per class

**Files:**
- Modify: `src/components/curriculum-planner/PlacementsView.tsx` (class name column; data load)

**Interfaces:**
- Consumes: `classSnapshot`, `snapshotDiff`, `fetchApprovals`, `approveClass`, `unapproveClass` (Task 2); `flags` (Task 3); `canSeeAdminJobs`; `confirmDialog`, `currentTeacher` from `useApp()`; `partNeedsUpdate` from `@/lib/dbUpdate`.

- [ ] **Step 1:** Load approvals for `theYear` in an effect keyed on the year (and after approve/unapprove); keep `{ data, missing }` in state.
- [ ] **Step 2:** Under each class name: approved and `snapshotDiff` empty → "✓ Approved · {approved_by_name} · {date}" (date as "29 Nov"); approved but different → "Changed since approved" (amber) and its lines, small; none → nothing. For `canSeeAdminJobs` accounts: **Approve** when not approved or changed; **Unapprove** when approved. Approve with any flag in the class's row → `confirmDialog({ title: 'Approve anyway?', message: <count> flags…, confirmLabel: 'Approve' })` first. Table missing: `canSeeAdminJobs` accounts see `partNeedsUpdate({ en: 'Approving', ko: '승인' }, { en: 'class approvals', ko: '반 승인' }, ko)` once above the grid (comment naming `supabase/migration-curriculum-class-approvals.sql`); others see nothing.
- [ ] **Step 3: Verify** with the three Global Constraints commands.
- [ ] **Step 4: Commit** `git add src/components/curriculum-planner/PlacementsView.tsx && git commit -m "Books by class: Kyla approves each class; any change to its books shows Changed since approved and what changed"`
