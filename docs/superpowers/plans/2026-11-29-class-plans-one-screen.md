# Class Plans as the One Pacing Screen: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the Year plan into the new Class plans (one class, all grades folding, sidebar of assigned books, follow-on books, teacher-added books), move assigning extras to Books by class, and delete the old Class plans and the Year plan tab.

**Architecture:** Pure helpers in a new `src/lib/classPlan.ts` (tested); `YearPlanView.tsx` is renamed and reshaped into `ClassPlanView.tsx` with two new pieces split out (`PlanSidebar.tsx`, `UnitPanel.tsx`); all timeline maths stays in year columns, and Spring/Fall zoom is a window over those columns. The year is lifted into `CurriculumView` and passed down.

**Tech Stack:** Next.js 14 app router, React, TypeScript, Tailwind, Supabase JS, vitest 2.1.9 (`npm install --no-save vitest@2.1.9` first; it is not in node_modules).

**Spec:** `docs/superpowers/specs/2026-11-29-class-plans-one-screen-design.md`

## Global Constraints

- No Supabase env locally: verify with `npx vitest run` and `NEXT_PUBLIC_SUPABASE_URL=https://placeholder.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=placeholder npx next build`. Delete `tsconfig.tsbuildinfo` before `npx tsc --noEmit` (stale buildinfo hides errors); filter its output to touched files, other errors are pre-existing.
- Teachers edit their own class only (`currentTeacher.english_class`); admin (`role === 'admin'`) and head teachers (`is_head_teacher`) edit any class. Everyone can look at any class.
- Pace is grey text, never red alarms; the only red is the existing "past the term/year" overflow.
- Every write logs through `logActivity` as the existing data functions do.
- Korean strings alongside English as the existing curriculum screens do (`ko ? … : …`).
- The word for tests in UI copy is "assessments", never "papers".
- Commit after each task; after the last, cherry-pick onto `main` in `/Users/kylachampion/Documents/GitHub/daewoo-english` (Kyla pushes from GitHub Desktop).
- SQL for Kyla is pasted inline in chat in a `sql` block, never as a path only.

## Review Focus

1. **A newly assigned book with no units on the plan** (the normal state now): its lane shows the book's name and nothing else, follow-on treats it as 0 weeks long, and nothing throws in `layoutPacing`, pins or the drag maths. Test in Task 1 (`followOnStarts` with `span: 0`).
2. **Follow-on pushing a book past the year end:** bars clip at the last column, the red "+N wk" overflow shows, and the book's end handle is still reachable. Test in Task 1 (start beyond `N`).
3. **Adding units out of book order** (Unit 5 when Units 1–4 and 7 are placed, rows with gaps in `sort_order`): Unit 5 lands between 4 and 7, existing rows keep their relative order, no duplicate `sort_order`. Test in Task 1.
4. **A year with no semester dates at all** (a brand-new year in the picker): the default year falls back to the active semester's year, and the page still renders with the assumed term shading. Test in Task 1.
5. **A viewer with no class** (admin whose `english_class` is not a placed class, or a teacher on leave): the class picker opens on the first class, and only admin/head can drag. Covered by the permission check in Task 5, Step 3.

---

## File structure

| File | Responsibility |
|---|---|
| `src/lib/classPlan.ts` (new) | Pure helpers: default year, follow-on starts, insert in book order, parts parsing, other classes, zoom window |
| `src/lib/__tests__/classPlan.test.ts` (new) | Tests for the above |
| `src/lib/curriculumPlacementsData.ts` | `placeUnits` (insert in book order), `assignBook` (placement with no units) |
| `src/lib/curriculumData.ts` | `addOwnBook` (teacher-added book: series, book, units, placement) |
| `supabase/migration-curriculum-book-creator.sql` (new) | `created_by` on `curriculum_books` |
| `src/lib/catalogueUpdate.ts` | Empty-level files matched by series + title |
| `scripts/catalogue/books/novel-study-a-wolf-called-wander.json` (new) | The novel study from Kyla's PDF |
| `src/components/curriculum-planner/CurriculumView.tsx` | Shared year, tabs without Year plan, `#year` → Class plans |
| `src/components/curriculum-planner/ClassPlanView.tsx` | Replaced by the reshaped Year plan |
| `src/components/curriculum-planner/YearPlanView.tsx` | Deleted (moved to ClassPlanView.tsx) |
| `src/components/curriculum-planner/PlanSidebar.tsx` (new) | Grade chips, assigned books, unit checkboxes, Add to the plan, + Add a book |
| `src/components/curriculum-planner/UnitPanel.tsx` (new) | Unit or module details, review weeks, Take off the plan |
| `src/components/curriculum-planner/PlacementsView.tsx` | Assign without unit checklist, trimmed card, last year + suggested next |
| `src/components/curriculum-planner/BookshelfView.tsx` | Edit rights for a teacher's own books |
| `src/components/curriculum-planner/ProgramMapView.tsx` | "Open plan" links set the shared year and the open grade |

---

### Task 1: Pure helpers

**Files:**
- Create: `src/lib/classPlan.ts`
- Test: `src/lib/__tests__/classPlan.test.ts`

**Interfaces:**
- Consumes: `SemesterLike`, `Term`, `YearWeeks`, `HolidayCounts`, `viewShift`, `CurriculumPlacement` from `@/lib/curriculumPacing`; `CurriculumUnit` from `@/lib/curriculumCore`.
- Produces:
  - `defaultPlanningYear(semesters: SemesterLike[], activeYear: string | undefined): string`
  - `followOnStarts(line: { id: string; term: Term; created_at: string; span: number }[], yw: YearWeeks, hc: HolidayCounts): Map<string, number>` (start of each book in year teaching weeks)
  - `insertInBookOrder(placed: { id: string; unit_id: string; sort_order: number }[], adding: CurriculumUnit[], bookUnits: CurriculumUnit[]): { id?: string; unit_id: string; sort_order: number }[]` (every row of the new order, numbered 1..n; rows with `id` are existing)
  - `parseParts(text: string): string[]`
  - `othersOnBook(all: CurriculumPlacement[], pl: CurriculumPlacement): CurriculumPlacement[]`
  - `zoomWindow(view: 'year' | 'spring' | 'fall', springCols: number, n: number): { c0: number; c1: number }`

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, it, expect } from 'vitest'
import { defaultPlanningYear, followOnStarts, insertInBookOrder, othersOnBook, parseParts, zoomWindow } from '../classPlan'

const sem = (academic_year: string, type: string, start_date: string | null) => ({ academic_year, type, start_date, end_date: start_date })
const yw = { spring: Array.from({ length: 20 }, (_, i) => ({ n: i + 1, monday: '', friday: '' })), fall: Array.from({ length: 20 }, (_, i) => ({ n: i + 1, monday: '', friday: '' })) }
const hc = { spring: 0, fall: 0 }

describe('defaultPlanningYear', () => {
  it('picks the newest year with a semester start date', () => {
    expect(defaultPlanningYear([sem('2026-2027', 'spring_mid', '2026-03-02'), sem('2027-2028', 'spring_mid', '2027-03-02'), sem('2028-2029', 'spring_mid', null)], '2026-2027')).toBe('2027-2028')
  })
  it('falls back to the active year when no year has dates', () => {
    expect(defaultPlanningYear([sem('2027-2028', 'spring_mid', null)], '2026-2027')).toBe('2026-2027')
    expect(defaultPlanningYear([], undefined)).toBe('')
  })
})

describe('followOnStarts', () => {
  it('starts the first book at its term and the next where it ends', () => {
    const m = followOnStarts([{ id: 'a', term: 'spring', created_at: '1', span: 6 }, { id: 'b', term: 'spring', created_at: '2', span: 10 }], yw, hc)
    expect(m.get('a')).toBe(0); expect(m.get('b')).toBe(6)
  })
  it('starts a fall book at fall unless an earlier book is still going', () => {
    expect(followOnStarts([{ id: 'a', term: 'spring', created_at: '1', span: 8 }, { id: 'f', term: 'fall', created_at: '0', span: 5 }], yw, hc).get('f')).toBe(20)
    expect(followOnStarts([{ id: 'y', term: 'year', created_at: '1', span: 25 }, { id: 'f', term: 'fall', created_at: '2', span: 5 }], yw, hc).get('f')).toBe(25)
  })
  it('treats a book with no units as 0 weeks and lets a pushed book run past the year', () => {
    const m = followOnStarts([{ id: 'e', term: 'spring', created_at: '1', span: 0 }, { id: 'a', term: 'spring', created_at: '2', span: 38 }, { id: 'b', term: 'spring', created_at: '3', span: 6 }], yw, hc)
    expect(m.get('a')).toBe(0); expect(m.get('b')).toBe(38)
  })
})

describe('insertInBookOrder', () => {
  const u = (id: string, sort_order: number) => ({ id, sort_order } as any)
  const book = [u('u1', 1), u('u2', 2), u('u3', 3), u('u4', 4), u('u5', 5), u('u6', 6), u('u7', 7)]
  it('puts a unit at its place in the book and renumbers', () => {
    const placed = [{ id: 'r1', unit_id: 'u1', sort_order: 1 }, { id: 'r4', unit_id: 'u4', sort_order: 4 }, { id: 'r7', unit_id: 'u7', sort_order: 9 }]
    expect(insertInBookOrder(placed, [book[4]], book)).toEqual([{ id: 'r1', unit_id: 'u1', sort_order: 1 }, { id: 'r4', unit_id: 'u4', sort_order: 2 }, { unit_id: 'u5', sort_order: 3 }, { id: 'r7', unit_id: 'u7', sort_order: 4 }])
  })
  it('ignores units already placed', () => {
    expect(insertInBookOrder([{ id: 'r1', unit_id: 'u1', sort_order: 1 }], [book[0]], book)).toEqual([{ id: 'r1', unit_id: 'u1', sort_order: 1 }])
  })
})

describe('parseParts', () => {
  it('takes one trimmed part per line, numbers repeats, caps at 60', () => {
    expect(parseParts(' Week 1 · Ch 1 Pack, 2 Watch \n\nWeek 2\nWeek 2')).toEqual(['Week 1 · Ch 1 Pack, 2 Watch', 'Week 2', 'Week 2 (2)'])
    expect(parseParts(Array.from({ length: 70 }, (_, i) => `P${i}`).join('\n'))).toHaveLength(60)
  })
})

describe('othersOnBook', () => {
  const pl = (id: string, english_class: string, grade: number, book_id = 'b', academic_year = '2027-2028') => ({ id, english_class, grade, book_id, academic_year, is_master: true } as any)
  it('lists other classes and grades on the same book and year, by class then grade, at most 6', () => {
    const me = pl('m', 'Snapdragon', 2)
    const all = [me, pl('x', 'Rose', 1), pl('y', 'Daisy', 3), pl('z', 'Daisy', 2), pl('w', 'Lily', 2, 'other'), pl('v', 'Iris', 2, 'b', '2026-2027')]
    expect(othersOnBook(all, me).map(x => x.id)).toEqual(['z', 'y', 'x'])
  })
})

describe('zoomWindow', () => {
  it('windows the year columns', () => {
    expect(zoomWindow('year', 20, 40)).toEqual({ c0: 0, c1: 40 })
    expect(zoomWindow('spring', 20, 40)).toEqual({ c0: 0, c1: 20 })
    expect(zoomWindow('fall', 20, 40)).toEqual({ c0: 20, c1: 40 })
  })
})
```

- [ ] **Step 2: Run the tests to see them fail**

Run: `npx vitest run src/lib/__tests__/classPlan.test.ts`
Expected: FAIL, cannot resolve `../classPlan`.

- [ ] **Step 3: Implement the six functions in `src/lib/classPlan.ts`**

- `defaultPlanningYear`: newest `academic_year` (string sort) among semesters with a non-null `start_date`; else `activeYear || ''`.
- `followOnStarts`: base = `viewShift(term, 'year', yw, hc)`; sort by base, then `created_at`; walking in that order, `start = max(base, end of every earlier book)`, `end = start + span`.
- `insertInBookOrder`: book position of each unit = its `sort_order` in `bookUnits`; merge placed rows and new units (skip units already placed); placed rows keep their current relative order, and a new unit goes before the first placed row whose book position is greater; renumber 1..n.
- `othersOnBook`: same `book_id`, same `academic_year`, `is_master`, not (same class and same grade); sort by class name then grade; first 6.
- `zoomWindow`: as the test.

- [ ] **Step 4: Run the tests to see them pass**

Run: `npx vitest run src/lib/__tests__/classPlan.test.ts`
Expected: PASS (all).

- [ ] **Step 5: Commit**

```bash
git add src/lib/classPlan.ts src/lib/__tests__/classPlan.test.ts
git commit -m "Class plans: helpers for the planning year, follow-on books, unit order, parts, other classes, zoom"
```

---

### Task 2: Data writes and the book-creator column

**Files:**
- Modify: `src/lib/curriculumPlacementsData.ts`
- Modify: `src/lib/curriculumData.ts`
- Create: `supabase/migration-curriculum-book-creator.sql`
- Modify: `src/lib/curriculumCore.ts` (`CurriculumBook.created_by?: string | null`)

**Interfaces:**
- Consumes: `insertInBookOrder`, `parseParts` (Task 1); `createPlacement`, `saveSeries`, `saveBook`.
- Produces:
  - `placeUnits(placementId: string, adding: CurriculumUnit[], existing: CurriculumPacing[], bookUnits: CurriculumUnit[], label: string): Promise<string | null>`: inserts the new rows (`weeks = default_weeks || 2`, `owner 'master'`) and updates `sort_order` of existing rows that moved; logs `Pacing: added N to <label>`.
  - `assignBook(d: PlacementDraft, teacherId: string, label: string): Promise<{ id: string | null; error: string | null }>`: `createPlacement(d, [], …)`.
  - `interface OwnBookDraft { title: string; kind: 'Novel study' | 'Reading' | 'Grammar' | 'Phonics' | 'Speaking' | 'Writing' | 'Other'; term: Term; parts: string }`
  - `addOwnBook(d: OwnBookDraft, at: { english_class: string; grade: number; academic_year: string }, teacherId: string, series: CurriculumSeries[]): Promise<{ bookId: string | null; placementId: string | null; error: string | null }>`

- [ ] **Step 1: Write the migration**

```sql
-- Who added a book. Set for books teachers add from Class plans; publisher books stay null.
ALTER TABLE curriculum_books ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES teachers(id) ON DELETE SET NULL;
```

- [ ] **Step 2: Implement `placeUnits` and `assignBook`**

`placeUnits` uses `insertInBookOrder`; when the RPC `curriculum_set_order` exists (see `migration-curriculum-atomic.sql`), send the reorder through it, else update rows one by one as `movePacing` does.

- [ ] **Step 3: Implement `addOwnBook`**

Series: reuse the series whose name equals the kind label (case-insensitive); otherwise create it on first use with kind `sequence`, strand = `reading` for Novel study and Reading, else the lower-case kind (`Other` → `other`), colour `plum` for Novel study, `slate` otherwise. Book: `level_number ''`, `title` = d.title, `status 'confirmed'`, `created_by` = teacherId (retry without `created_by` if the error mentions the column). Units: `parseParts(d.parts)`, `sort_order` 1..n, `default_weeks 1`. Then `assignBook({ book_id, ...at, term: d.term }, …)`. Log `created` with `Added <title> to <class> G<grade>` (logActivity records who). Errors: empty title → `'Give the book a title'`; no parts → `'Add at least one part, one per line'`.

- [ ] **Step 4: Type-check**

Run: `rm -f tsconfig.tsbuildinfo && npx tsc --noEmit -p . 2>&1 | grep -E "curriculumPlacementsData|curriculumData|curriculumCore"; git checkout tsconfig.tsbuildinfo`
Expected: no lines.

- [ ] **Step 5: Commit**

```bash
git add src/lib/curriculumPlacementsData.ts src/lib/curriculumData.ts src/lib/curriculumCore.ts supabase/migration-curriculum-book-creator.sql
git commit -m "Curriculum: place units in book order, assign a book with no units, teachers add their own books"
```

---

### Task 3: Novel books in the book files

**Files:**
- Modify: `src/lib/catalogueUpdate.ts` (`UpdateDb.books` gains `title: string`; `planBook`)
- Modify: `src/lib/catalogueUpdateData.ts` (select `title` into `UpdateDb`)
- Test: `src/lib/__tests__/catalogueUpdate.test.ts`
- Create: `scripts/catalogue/books/novel-study-a-wolf-called-wander.json`
- Regenerate: `src/data/catalogue.json` via `python3 -I scripts/catalogue/books/build.py`

**Interfaces:**
- Produces: `planBook(entry, db)` matches a file whose `book.level === ''` to the series book with the same title (case-insensitive, trimmed), never to another empty-level book.

- [ ] **Step 1: Write the failing test** in `catalogueUpdate.test.ts`:

```ts
it('matches a novel by title, not by its empty level', () => {
  const db = { ...baseDb, series: [{ id: 's', name: 'Novel study' }], books: [{ id: 'mine', series_id: 's', level_number: '', title: 'Wonder' }, { id: 'wolf', series_id: 's', level_number: '', title: 'A Wolf Called Wander' }], units: [], pacing: [], placements: [] }
  const entry = { key: 'novel-study-a-wolf-called-wander', version: 'v1', book: { series: 'Novel study', level: '', title: 'A Wolf Called Wander', units: [] } } as any
  expect(planBook(entry, db as any).bookId).toBe('wolf')
  expect(planBook({ ...entry, book: { ...entry.book, title: 'Hatchet' } }, db as any).status).toBe('new')
})
```

(`baseDb` = whatever fixture the file already builds; reuse it.)

- [ ] **Step 2: Run it to see it fail**

Run: `npx vitest run src/lib/__tests__/catalogueUpdate.test.ts`
Expected: FAIL (`bookId` is `mine`).

- [ ] **Step 3: Change `planBook`**: when `book.level === ''`, `target` = series book with equal title; else as today. Add `title` to the `UpdateDb` read.

- [ ] **Step 4: Run it to see it pass**, plus the whole file. Expected: PASS.

- [ ] **Step 5: Write the Wolf book file** from `/Users/kylachampion/Desktop/A Wolf Called Wander Grade 5 Novel Study Proposal.pdf`, in the format of `scripts/catalogue/books/FORMAT.md`:
  - `series "Novel study"`, `level ""`, `title "A Wolf Called Wander"`, `strand "reading"`, `color "plum"`, `kind "sequence"`, `source "A Wolf Called Wander Grade 5 Novel Study Proposal (Snapdragon, spring 2027)"`.
  - 10 units, `default_weeks 1`, titled `Week N · Ch A Name, B Name` (Week 1 · Ch 1 Pack, 2 Watch … Week 10 · Ch 19 Howl, 20 Pack); `summary` = `Big question: …` plus the week's language focus, phonics/vocab, listening and journey thread lines.
  - 4 lessons per unit from the appendix: title = lesson focus (`Ch 1 discussion`, `Character traits + evidence`, …), notes = the activities with minutes.
  - 3–5 objectives per unit following `scripts/catalogue/objectives/BRIEF.md` (lower-case verb first, 4–20 words, 1–3 CCSS RL/RI/W/SL/L grade 5 codes, 1–2 WIDA codes), drawn from the unit goals and that week's Wed/Fri skills.

- [ ] **Step 6: Check and build the catalogue**

Run: `python3 -I scripts/catalogue/books/check.py scripts/catalogue/books/novel-study-a-wolf-called-wander.json && python3 -I scripts/catalogue/books/build.py`
Expected: check prints no errors; `src/data/catalogue.json` now contains `A Wolf Called Wander`. If `check.py` rejects an empty level, allow it when `title` is set and say so in the commit.

- [ ] **Step 7: Commit**

```bash
git add src/lib/catalogueUpdate.ts src/lib/catalogueUpdateData.ts src/lib/__tests__/catalogueUpdate.test.ts scripts/catalogue/books/ src/data/catalogue.json
git commit -m "Book update: novels matched by title; A Wolf Called Wander from the Grade 5 proposal"
```

---

### Task 4: One year for the page, tabs without the Year plan

**Files:**
- Modify: `src/components/curriculum-planner/CurriculumView.tsx`

**Interfaces:**
- Consumes: `defaultPlanningYear` (Task 1); `academicYears` (where `YearPlanView` imports it from).
- Produces: `CurriculumView` holds `year`/`setYear` and passes `year: string; onYear: (y: string) => void` to `ClassPlanView` and `PlacementsView`. `ProgramMapView` is not given the year (it keeps its own, current year). It listens for `window` event `daewoo:plan-target` `{ cls, grade, year }` and sets the year and the tab.

- [ ] **Step 1:** Tabs become `plans | week | books | bookshelf`; `tabFromHash('year')` returns `'plans'`. Remove the `GanttChart` import if unused.
- [ ] **Step 2:** `const [year, setYear] = useState('')`; `theYear = year || defaultPlanningYear(semesters, activeSemester?.academic_year)`.
- [ ] **Step 3: Commit** with Task 5 (the two only build together).

---

### Task 5: The Year plan becomes Class plans

**Files:**
- Delete: `src/components/curriculum-planner/ClassPlanView.tsx` (old)
- Move: `git mv src/components/curriculum-planner/YearPlanView.tsx src/components/curriculum-planner/ClassPlanView.tsx`

**Interfaces:**
- Consumes: Task 1 helpers; `year`/`onYear` props (Task 4).
- Produces: `export default function ClassPlanView({ year, onYear }: { year: string; onYear: (y: string) => void })`; renders `PlanSidebar` (Task 6) and `UnitPanel` (Task 7) at marked places; exposes to them `canEdit: boolean`, `cls: string`, `theYear: string`.

- [ ] **Step 1: Remove** Present (state, button, keyboard exit, `fixed inset-0` wrapper), the last-year column, the suggestion dashed bar and `placeSuggestion`/`choose`/`PlaceForm`/`PlacementCard` use, the slim "add a book" row, and the header comment's meeting wording. Keep the class arrows (‹ Daisy ›) and ← → keys.
- [ ] **Step 2: Year from props:** the year `<select>` calls `onYear`; `theYear = year`.
- [ ] **Step 3: Permissions:** `canEdit = canManage || currentTeacher?.english_class === cls`; every drag, grip, review and panel action checks `canEdit` instead of `canManage`. Default `cls` = own class if placed, else `PLACED_ENGLISH_CLASSES[0]`.
- [ ] **Step 4: Follow-on:** per grade and strand, build `line` from that row's placements (`span` = `totalWeeks(rowsOf(pl.id))`) and replace every `viewShift(pl.term, 'year', …)` for drawing, pins, drag and the live readout with `followOnStarts(...).get(pl.id)`. Draft lengths during a drag feed the span, so books after the dragged one move live.
- [ ] **Step 5: Zoom:** segmented Year / Spring / Fall in the top bar (remembered under localStorage key `classplan-zoom`). `pos(col)` becomes `((col - c0) / (c1 - c0)) * 100%` with the lane `overflow-hidden`; week header shows dates in Spring/Fall (the old Class plans' header), months in Year. Drag converts pointer x back with the same window.
- [ ] **Step 6: Folding grades:** each grade is a section; header `G2 ▸/▾`, the grade's book names, and when folded a 6 px strip per book across the year. Open grades stored under localStorage key `classplan-open:<cls>` (array of grades); default all open on first visit. Level-test pins and today line span the open grades.
- [ ] **Step 7: Aim flags:** draw each placement's `aim_date` flag and the grey "N wk after it" text as the old Class plans did.
- [ ] **Step 8: Reset to suggested lengths:** clicking a book's name in the lane label (editors only) offers "Reset to suggested lengths" → `patchMasterRows` with each unit's `default_weeks || 2`.
- [ ] **Step 9: Type-check, test, build**

Run: `rm -f tsconfig.tsbuildinfo && npx tsc --noEmit -p . 2>&1 | grep curriculum-planner; git checkout tsconfig.tsbuildinfo; npx vitest run; NEXT_PUBLIC_SUPABASE_URL=https://placeholder.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=placeholder npx next build`
Expected: no curriculum-planner type errors; tests pass; `✓ Compiled successfully`.

- [ ] **Step 10: Commit**

```bash
git add -A src/components/curriculum-planner/
git commit -m "Class plans: the Year plan becomes the one pacing screen (all grades folding, zoom, follow-on books, teachers edit their class)"
```

---

### Task 6: The sidebar

**Files:**
- Create: `src/components/curriculum-planner/PlanSidebar.tsx`
- Modify: `src/components/curriculum-planner/ClassPlanView.tsx` (render it left of the table)

**Interfaces:**
- Consumes: `placeUnits`, `addOwnBook` (Task 2); `groupByModule` (`@/lib/curriculumPacing`) for anthologies; `isSchoolLink` (`@/lib/curriculumCore`).
- Produces: `export default function PlanSidebar(props: { p: Planner; cls: string; year: string; grade: number; onGrade: (g: number) => void; canEdit: boolean; ko: boolean; me: string; fail: (e: string | null) => boolean })`

- [ ] **Step 1:** Grade chips G1–G5 (picked grade follows the last section opened; remembered under `classplan-sidebar-grade`).
- [ ] **Step 2:** For each placement of `cls`, picked grade, `year` (`is_master`): a folding book header (colour edge, name, term tag) and its units in book order with checkboxes; placed units crossed out and disabled. Anthology books: stories grouped by module with a module tick (StoryPicker shape).
- [ ] **Step 3:** "Add N units to the plan" (N from ticked) → `placeUnits`, then `p.reload()`, clear ticks. Hidden when `!canEdit`.
- [ ] **Step 4:** "+ Add a book" at the foot (editors of this class only): title, kind select, term select (Spring / Fall / Whole year), parts textarea with placeholder `Week 1 · Ch 1 Pack, 2 Watch`; Save → `addOwnBook` for `{ english_class: cls, grade, academic_year: year }`, reload, open that book.
- [ ] **Step 5:** Empty state: "No books for G<n> yet." plus, for admin, "Assign them on Books by class."
- [ ] **Step 6: Build and commit**

Run the Task 5 Step 9 commands. Expected: same.

```bash
git add src/components/curriculum-planner/PlanSidebar.tsx src/components/curriculum-planner/ClassPlanView.tsx
git commit -m "Class plans: sidebar of assigned books, add units to the plan, add your own book"
```

---

### Task 7: Unit panel and other classes

**Files:**
- Create: `src/components/curriculum-planner/UnitPanel.tsx`
- Modify: `src/components/curriculum-planner/ClassPlanView.tsx`

**Interfaces:**
- Consumes: `dropPacingMany`, `setReviewWeeks`; `othersOnBook` (Task 1); the old Class plans panel markup (git history: `ClassPlanView.tsx` before Task 5, the `opened && openedUnit` block).
- Produces: `export default function UnitPanel(props: { p: Planner; pl: CurriculumPlacement; rows: CurriculumPacing[]; from: number; to: number; canEdit: boolean; ko: boolean; onClose: () => void; fail: (e: string | null) => boolean })` (`from`/`to` = row indexes; one unit when equal, a module otherwise)

- [ ] **Step 1:** Panel content for one unit: as the old Class plans (title, book · badge · lessons · weeks, summary, objective bank only, lessons, CCSS chips, files, Done shown read-only). Add "Review after this unit: None / ½ / 1 / 2" (`setReviewWeeks`) and "Take off the plan" (`dropPacingMany([row.id])`), both for editors.
- [ ] **Step 2:** Module (anthology) variant: the module name, its stories each with Take off the plan, and a panel-level "Take off the plan" removing all its rows.
- [ ] **Step 3:** In `ClassPlanView`, clicking a bar (no drag) opens `UnitPanel` under the open grade's section instead of the review popover; review blocks keep the popover with Remove.
- [ ] **Step 4:** "Show other classes on my books" switch in the top bar (localStorage `classplan-others`). On: under each subject line, a 16 px dashed row per `othersOnBook` result for each book on the line, labelled `↳ Daisy G2`, drawn with that placement's own `followOnStarts` among its own line, read-only.
- [ ] **Step 5: Build and commit** (Task 5 Step 9 commands).

```bash
git add src/components/curriculum-planner/UnitPanel.tsx src/components/curriculum-planner/ClassPlanView.tsx
git commit -m "Class plans: unit panel with review weeks and take off the plan; other classes on the same book"
```

---

### Task 8: Books by class, Bookshelf, All classes this week

**Files:**
- Modify: `src/components/curriculum-planner/PlacementsView.tsx`
- Modify: `src/components/curriculum-planner/BookshelfView.tsx`
- Modify: `src/components/curriculum-planner/ProgramMapView.tsx`

**Interfaces:**
- Consumes: `assignBook` (Task 2); `lastYearFor`, `suggestBook` (`@/lib/yearPlan`); `year`/`onYear` props (Task 4).

- [ ] **Step 1: PlaceForm** assigns: book + term only, Save → `assignBook`; no StoryPicker, no range, no unit checklist. Button text "Assign".
- [ ] **Step 2: PlacementCard** keeps term change, remove, aim date and Copy another grade's books; drops lengths, reorder, add/drop units, range and the unit list (replace with "Pacing is set on Class plans." and a link `#plans?cls=…&grade=…`).
- [ ] **Step 3: Last year and suggested next** per class-and-grade cell: grey "Last year: IR 1" from `lastYearFor` (classes move up a grade in March: G3 looks at last year's G2, G1 at last year's G1) and, when the cell has no book for that strand, a dashed chip "Next level: Into Reading 2" / "Carry on: …" / "Same as last year: …" (wording from the Year plan's `sugText`) that assigns it for the whole year on click.
- [ ] **Step 4: Year** from props, its own picker removed or wired to `onYear`.
- [ ] **Step 5: Bookshelf:** a book whose `created_by === currentTeacher.id` gets the same edit controls as admin for that book only (units, lessons, objectives, delete when unused). Publisher books unchanged.
- [ ] **Step 6: All classes this week:** "Open plan" dispatches `daewoo:plan-target` `{ cls, grade, year }` and sets `#plans`; `ClassPlanView` opens that class with that grade's section open.
- [ ] **Step 7: Full check**

Run: `npx vitest run` and the build command.
Expected: all tests pass; `✓ Compiled successfully`.

- [ ] **Step 8: Commit and copy to main**

```bash
git add -A src/components/curriculum-planner/
git commit -m "Books by class assigns books and suggests the next one; teachers edit their own books; Open plan lands on Class plans"
cd /Users/kylachampion/Documents/GitHub/daewoo-english && git cherry-pick <each commit of this plan, oldest first>
```

Then give Kyla, inline, the SQL from `supabase/migration-curriculum-book-creator.sql` and the steps: run it, push, Update the books → load A Wolf Called Wander, assign it to Snapdragon G5 spring 2027–2028.
