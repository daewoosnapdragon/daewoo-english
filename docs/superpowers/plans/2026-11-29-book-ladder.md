# Book ladder pop-up Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On Books by class, **+ Place** opens a pop-up showing each subject's ladder of books (easiest first) with last year / next / jump 2 marks, the neighbouring classes, and Assign.

**Architecture:** The ladders are a constant in a new pure module `src/lib/bookLadder.ts`, resolved against the live books and placements by pure helpers (unit-tested). A new component `BookLadderModal.tsx` draws them inside the shared `Overlay`; `PlacementsView.tsx` opens it from + Place and loses the last-year line, the suggestion chips and the inline Place form.

**Tech Stack:** Next.js / React / TypeScript, Tailwind classes as used in `PlacementsView.tsx`, vitest.

**Spec:** `docs/superpowers/specs/2026-11-29-book-ladder-design.md`

## Global Constraints

- No SQL, no database change. Books by class stays admin and head teacher only.
- Ladder order (easiest first), series names and levels exactly as stored:
  - reading, one track: `Easy Reading` 1, 2, 3 → `Rich Reading` Basic 1, Basic 1 Plus, Basic 2, Basic 2 Plus, Basic 3, Basic 3 Plus, Intermediate 1, Intermediate 1 Plus, Intermediate 2, Intermediate 2 Plus, Intermediate 3, Intermediate 3 Plus → `Wonderskills Reading` Intermediate 1, Intermediate 2, Intermediate 3, Advanced 1, Advanced 2, Advanced 3, Master 1, Master 2, Master 3 → `Into Reading` 1, 2, 3, 4 → `Novel study` (every book in the series, by title).
  - phonics, two tracks: `Super Phonics` 1–5, whose step after 5 is `Science of Reading` 1; `Science of Reading` 1–9.
  - speaking, one track: `Hand in Hand` Starter, 1, 2, 3, 4, 5, 6.
- Subjects appear in the order Reading, Phonics, Speaking.
- Books match rungs by series name and `level_number`, both trimmed and case-insensitive.
- Neighbours follow `PLACED_ENGLISH_CLASSES`: Lily, Camellia, Daisy, Sunflower, Marigold, Snapdragon; same grade, the year being planned.
- "Last year" uses the existing `lastYearFor` (grade below; G1 uses last year's G1). Latest = fall, then year, then spring.
- Every label has a Korean form (`ko ? … : …`) like the rest of `PlacementsView.tsx`.
- Copy: "not in the app yet", "already placed for this term", "Nothing yet", "Other books…", "Assign", "moves up from <class> G<n>", "after Super Phonics 5, a class can review in Science of Reading".
- Verify: `npx vitest run`, `rm -f tsconfig.tsbuildinfo && npx tsc --noEmit -p . | grep -E "bookLadder|BookLadderModal|PlacementsView|BookshelfView|yearPlan"` (other files have older errors), and `NEXT_PUBLIC_SUPABASE_URL=https://placeholder.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=placeholder npx next build`.

## Review Focus

1. A ladder book that is retired: it stays drawn (so last year's retired book still shows) but cannot be picked, and next / jump 2 step over it.
2. A rung with no book (Rich Reading Basic 2 today): it can carry the **next** mark, drawn greyed "not in the app yet", and cannot be picked.
3. A book whose series name is not on any ladder, or whose level is not listed (a teacher-added "Other" book, a typo'd level): it lands in Other books, never disappears.
4. Last year's class had two books on one track (spring Basic 2 Plus, fall Basic 3): marks count from the fall one.
5. The pop-up open while the year picker changes, or after Assign reloads the planner: it shows the new state and does not close or crash.

---

### Task 1: The ladders and their helpers

**Files:**
- Create: `src/lib/bookLadder.ts`
- Test: `src/lib/__tests__/bookLadder.test.ts`

**Interfaces:**
- Consumes: `CurriculumBook`, `CurriculumSeries`, `Strand` from `@/lib/curriculumCore`; `CurriculumPlacement`, `Term` from `@/lib/curriculumPacing`; `PLACED_ENGLISH_CLASSES` from `@/types`.
- Produces:
  ```ts
  export interface LadderGroup { series: string; levels: string[] | 'all' }        // 'all' = every book in the series, by title
  export interface LadderTrack { id: string; groups: LadderGroup[]; then?: string } // then = track id the step after the last rung goes to
  export interface Ladder { strand: Strand; tracks: LadderTrack[] }
  export const LADDERS: Ladder[]                                                    // the Global Constraints order
  export interface Rung { key: string; series: string; level: string; book: CurriculumBook | null; pickable: boolean } // key = `${trackId}:${index}`; pickable = book && status !== 'retired'
  export interface ResolvedTrack { id: string; then?: string; groups: { series: string; rungs: Rung[] }[] }
  export interface ResolvedLadder { strand: Strand; tracks: ResolvedTrack[] }
  export function resolveLadders(books: CurriculumBook[], series: CurriculumSeries[]): { ladders: ResolvedLadder[]; others: CurriculumBook[] }
  export type Mark = 'last' | 'next' | 'jump' | 'lower'
  export function ladderMarks(ladder: ResolvedLadder, lastYear: CurriculumPlacement[]): Map<string, Mark> // rung key → mark
  export function neighbours(cls: string): { below: string | null; above: string | null }
  export function compareLevels(seriesName: string, a: string, b: string): number
  ```

- [ ] **Step 1: Write the failing tests** in `src/lib/__tests__/bookLadder.test.ts`, with small `bk(id, series_id, level, status?)`, `se(id, name)` and `pl(id, book_id, term)` factories (shape as in `yearPlan.test.ts`):
  - `resolveLadders` puts reading, phonics, speaking in that order; reading has one track whose groups are Easy Reading, Rich Reading, Wonderskills Reading, Into Reading, Novel study; phonics has two tracks and the Super Phonics track's `then` is the Science of Reading track id.
  - Hand in Hand rungs read Starter, 1, 2, 3, 4, 5, 6; Wonderskills reads Intermediate 1 … Master 3 in the constraint order.
  - With no `Basic 2` book, the Rich Reading `Basic 2` rung has `book: null, pickable: false`.
  - A retired ladder book has `book` set and `pickable: false`, and is not in `others`.
  - A book in series `"Grammar Fun"` and a `Rich Reading` book with level `"Basic 9"` are both in `others`; a retired unmatched book is not.
  - Matching ignores case and spaces: series `" rich reading "`, level `"basic 1 plus"` lands on the Basic 1 Plus rung.
  - Novel study: two books titled `"Wonder"` and `"A Wolf Called Wander"` give rungs in title order (Wolf first).
  - `ladderMarks` with last year = fall `Basic 3`: Basic 3 → `last`, Basic 3 Plus → `next`, Intermediate 1 → `jump`, Easy Reading 1 … Basic 2 Plus → `lower`.
  - Two last-year books on one track (spring Basic 2 Plus, fall Basic 3) → marks count from Basic 3; Basic 2 Plus is `lower`.
  - Across series: last year Rich Reading Intermediate 3 Plus → next Wonderskills Intermediate 1, jump Intermediate 2.
  - Track link: last year Super Phonics 5 → next Science of Reading 1, jump Science of Reading 2; Super Phonics 4 → next 5, jump Science of Reading 1.
  - No book for Basic 2: last year Basic 1 Plus → next is the Basic 2 rung (missing rungs count), jump Basic 2 Plus.
  - Retired Basic 3: last year Basic 2 Plus → next Basic 3 Plus (retired rungs are stepped over).
  - End of a ladder: last year Hand in Hand 6 → only `last` and `lower` marks. Last year the only Novel study book → that rung is `last` and there is no next.
  - No last-year book on a track → no marks on that track.
  - `neighbours('Lily')` → `{ below: null, above: 'Camellia' }`; `neighbours('Snapdragon')` → `{ below: 'Marigold', above: null }`; `neighbours('Daisy')` → Camellia / Sunflower.
  - `compareLevels('Hand in Hand', 'Starter', '1') < 0`; `compareLevels('Wonderskills Reading', 'Advanced 1', 'Intermediate 3') > 0`; levels not on a ladder fall back to `localeCompare(…, { numeric: true })` and sort after ladder levels.

- [ ] **Step 2: Run** `npx vitest run src/lib/__tests__/bookLadder.test.ts` — expect FAIL (module not found).

- [ ] **Step 3: Implement `src/lib/bookLadder.ts`.** `ladderMarks`: for each track, take the latest last-year placement (fall > year > spring) whose book is on that track; mark it `last`, earlier rungs on that track `lower`; walk forward from it over rungs (skipping rungs whose book is retired, not skipping missing ones), following `then` at a track's end into the linked ladder track, for `next` then `jump`. When marks collide on one rung, keep the stronger: last > next > jump > lower. Header comment in the file's style says the order is Kyla's (29 Nov 2026) and is changed by editing `LADDERS`.

- [ ] **Step 4: Run** `npx vitest run src/lib/__tests__/bookLadder.test.ts` — expect PASS.

- [ ] **Step 5: Commit** `git add src/lib/bookLadder.ts src/lib/__tests__/bookLadder.test.ts && git commit -m "Book ladders: Kyla's order per subject, resolved against the books, with last year / next / jump 2 marks"`

### Task 2: The pop-up on Books by class

**Files:**
- Create: `src/components/curriculum-planner/BookLadderModal.tsx`
- Modify: `src/components/curriculum-planner/PlacementsView.tsx` (grid cell around lines 120–150; `PlaceForm` at 194–228; `lastIn`/`suggestionsFor`/`assignSuggestion` at 79–98; header comment lines 16–20)

**Interfaces:**
- Consumes: everything Task 1 produces; `lastYearFor` from `@/lib/yearPlan`; `assignBook` from `@/lib/curriculumPlacementsData`; `Overlay` from `@/components/ui/Overlay`; `Planner` from `./usePlanner`.
- Produces: `export default function BookLadderModal({ p, ko, me, cls, grade, year, prevYear, terms, fail, onClose }: { p: Planner; ko: boolean; me: string; cls: string; grade: number; year: string; prevYear: string; terms: Term[]; fail: (e: string | null) => boolean; onClose: () => void })`

- [ ] **Step 1: Build `BookLadderModal.tsx`** to the approved mockup (`.superpowers/brainstorm/11715-1795931976/content/ladder-modal.html`), inside `<Overlay>` with a `fixed inset-0 bg-black/40 z-[100]` backdrop (as `ReadingLevelsView.tsx:691`), closing on ✕, Esc and a backdrop click.
  - Header: `{cls} · Grade {grade}` · `planning {year}` · `moves up from {cls} G{grade > 1 ? grade - 1 : 1}`.
  - A key line: lower, last year, next, jump 2, neighbour tags.
  - One section per resolved ladder that has at least one rung with a book; each track a row of series groups (group label above, rungs with `levelShort(level)`, full name in `title`); phonics rows labelled by series with the review note between them. Groups wrap as whole groups.
  - Rung tags under the label: `last yr`, `next`, `jump 2` from `ladderMarks(ladder, lastYearFor(p.placements, cls, grade, prevYear, () => true).placements)`; neighbour tags `{class} G{grade}` for each neighbour's master placements this year; this class's own placements this year tagged with the term.
  - A rung with `book: null` is greyed with "not in the app yet"; a non-pickable rung is not clickable.
  - "Side by side this year": three boxes (lower neighbour, this class, upper neighbour; a missing neighbour box is left out), books with term; this class's box also lists last year's books; an empty neighbour shows "Nothing yet" and its last-year books.
  - Bottom bar: the picked book's name (`bookName`), Term select (`terms`, default `'year'` when offered, else the first), the duplicate warning computed as in the old `PlaceForm`, **Assign** (`assignBook(...)` then `await p.reload()`, keep the pop-up open, clear the pick), and **Other books…** toggling a select of `others` sorted by series name then `compareLevels`.
- [ ] **Step 2: Wire it into `PlacementsView.tsx`.** + Place sets `placing` and renders `<BookLadderModal … onClose={() => setPlacing(null)} />` instead of the inline `PlaceForm`; the panel under the row then only shows for `copying` and `opened`. Remove the "Last year:" line, the suggestion chips, `suggestionsFor`, `assignSuggestion`, `busy`, and `PlaceForm`; update the header comment to say + Place opens the ladder. Remove imports left unused.
- [ ] **Step 3: Verify.** Run the Global Constraints `tsc` grep (no lines for these files), `npx vitest run` (all pass), and the `next build` (compiles).
- [ ] **Step 4: Commit** `git add src/components/curriculum-planner/BookLadderModal.tsx src/components/curriculum-planner/PlacementsView.tsx && git commit -m "Books by class: + Place opens the book ladder with last year, next, jump 2 and the classes either side"`

### Task 3: Level order everywhere, dead helpers out

**Files:**
- Modify: `src/components/curriculum-planner/BookshelfView.tsx:78`
- Modify: `src/lib/yearPlan.ts` (`nextBook` ~line 70, `suggestBook` ~line 94)
- Modify: `src/lib/__tests__/yearPlan.test.ts` (their tests)

**Interfaces:**
- Consumes: `compareLevels(seriesName, a, b)` from Task 1.

- [ ] **Step 1:** `grep -rn "suggestBook\|nextBook" src --include="*.ts" --include="*.tsx"` — expect only `yearPlan.ts` and its test after Task 2. Delete both functions and their tests (and their names from the test's import lines).
- [ ] **Step 2:** In `BookshelfView.tsx:78`, sort a series' books with `compareLevels(s.name, a.level_number, b.level_number)`.
- [ ] **Step 3: Verify** with the three Global Constraints commands.
- [ ] **Step 4: Commit** `git add -A src/lib/yearPlan.ts src/lib/__tests__/yearPlan.test.ts src/components/curriculum-planner/BookshelfView.tsx && git commit -m "Bookshelf sorts levels by the ladder; drop the unused next-level helpers"`
