# Books by class: the book ladder pop-up — design

Talked through with Kyla, 29 Nov 2026. A small change to one screen; mockup approved ("yes this looks good").

## Why

At the placement meeting Kyla has Books by class open and decides each class's books for the year. Today **+ Place** is a dropdown of every book, sorted by series name then level as text. It shows nothing about how difficulty builds, so the room cannot see what comes next, cannot weigh a **double jump** for a class that is ready, and cannot check that neighbouring classes line up. The "Last year:" lines under each grade box "aren't super helpful" where they are.

## What success looks like

Kyla clicks **+ Place** on Camellia G3 and one pop-up shows, per subject, the ladder of books from easiest to hardest, where Camellia was last year, the next book and the one after it, where Lily G3 and Daisy G3 are this year, and the three classes' books side by side. She clicks a rung, picks a term, presses Assign, and does the next subject without closing it.

## The ladders (Kyla's order)

Written into the app (approach A below). Easiest first.

- **Reading, one ladder:** Easy Reading 1, 1 Plus, 2, 2 Plus, 3, 3 Plus (Plus books added 29 Nov: "After each level") → Rich Reading Basic 1, Basic 1 Plus, Basic 2, Basic 2 Plus, Basic 3, Basic 3 Plus, Intermediate 1, Intermediate 1 Plus, Intermediate 2, Intermediate 2 Plus, Intermediate 3, Intermediate 3 Plus → Wonderskills Reading Intermediate 1, 2, 3, Advanced 1, 2, 3, Master 1, 2, 3 → Into Reading 1, 2, 3, 4 → Novel study (every book in the series).
- **Phonics, two tracks:** Super Phonics 1–5 (the lower classes: Lily to Daisy, sometimes Sunflower); Science of Reading 1–9 (the upper classes). A lower class may go on to Science of Reading after Super Phonics 5 to review phonics: the step after Super Phonics 5 is Science of Reading 1.
- **Speaking:** Hand in Hand Starter, 1, 2, 3, 4, 5, 6.

Rich Reading Basic 2 is on the ladder but not in the app yet (no syllabus file was ever loaded; Kyla's Downloads has Basic 1, Basic 3, Basic Plus 1 and Basic Plus 2 only). A rung whose book is not in the app shows greyed, "not in the app yet", and cannot be picked.

## Goals

1. **The pop-up.** **+ Place** in a grade box opens it (it replaces the inline Place form under the grid). Header: class · grade · year being planned · "moves up from <class> G<grade−1>" (G1: last year's G1). Closes with ✕ or Esc. It stays open after Assign.
2. **One section per subject** in the order Reading, Phonics, Speaking. Each track is a row of rungs grouped under its series name; Phonics draws its two tracks as two rows with the note "after Super Phonics 5, a class can review in Science of Reading".
3. **Marks on the rungs:**
   - **last year**: this class's books from last year (the existing `lastYearFor`: the grade below, G1 uses last year's G1), outlined.
   - **lower**: rungs before the last-year rung on the same track, greyed.
   - **next** (solid) and **jump 2** (dashed): the one and two rungs after the latest last-year book on that track (latest = fall, then year, then spring, as `suggestBook` does). Past the end of Super Phonics, next continues into Science of Reading 1. At the end of a ladder (Hand in Hand 6, the last novel) there is no next.
   - **already assigned this year** for this class: tagged with its term; picking it for an overlapping term shows "already placed for this term", as today.
   - **neighbours**: the classes either side in `PLACED_ENGLISH_CLASSES` order (Lily, Camellia, Daisy, Sunflower, Marigold, Snapdragon), same grade, year being planned, tagged on their books' rungs ("Lily G3"). Lily has no lower neighbour, Snapdragon no upper one.
   - A track with no last-year book has no last year / next / jump marks.
4. **Side by side this year:** three boxes, lower neighbour · this class · upper neighbour, each listing its books for the year with their term. This class's box also shows last year's books. A neighbour with nothing assigned yet shows "Nothing yet" and its last-year books.
5. **Bottom bar:** the picked book, Term (Spring, Fall, Whole year), **Assign** (uses `assignBook`, as today), and **Other books…**, which shows the old full list for any book not on a ladder (teacher-added books outside the Novel study, new series not placed yet).
6. **The grade box gets simpler:** it keeps its book chips (click → the existing card), **+ Place** and Copy. The "Last year:" line and the suggestion chips (Same as last year / Carry on / Next level) go.
7. **Level order fixed everywhere:** "Next level" and book lists follow the ladder, so Hand in Hand Starter comes before 1 and Wonderskills runs Intermediate → Advanced → Master. Books not on a ladder keep today's sort, after the ladder books.

## Non-goals

- Editing the ladder in the app. Kyla asks Claude to change the ladder file.
- Class plans, All classes this week and the Bookshelf are unchanged.
- Loading Rich Reading Basic 2 (needs Kyla's syllabus spreadsheet).
- Grammar, writing or other subjects: no ladders until there are books for them.

## Anti-goals

- Losing a book: everything assignable through the old dropdown stays assignable (through the ladder or Other books).
- Red or alarm colours for jumps; jump 2 is an option, not a warning.

## Constraints

- Books by class is admin and head teacher only (unchanged). No SQL, no database change.
- Books are matched to rungs by series name and `level_number` (Novel study: by series alone, ordered by title).
- No Supabase env locally: verify with unit tests, `tsc` on touched files and `next build`; Kyla checks live.

## Approaches

- **A. The ladders written into the app (chosen, 29 Nov: "Yes, write the ladders into the app").** One small file lists subject → tracks → series → levels. No SQL; fixes the level sorting. Changing the order or placing a new series is a request to Claude; until then a new series sits in Other books.
- B. Ladder position and track stored with each series, dragged into order on the Bookshelf. Kyla could change it herself, but it needs new columns, SQL and an editing screen to build and keep.

## Calls made by Claude (Kyla can overturn)

- **+ Place** opens the pop-up; the last-year line and suggestion chips leave the grade box.
- "Last year", "next" and "jump 2" are counted from this class's books in the grade below last year.
- Neighbours are the same grade in the year being planned; with nothing yet, their last year shows instead.
- Other books… holds anything not on a ladder.
- No "same book again" at the end of a ladder (the old chips offered a one-book series again); a missing rung such as Basic 2 still counts as a step, so **next** can land on it greyed.
- The pop-up stays open after Assign.

## Left to the builder

- Where the ladder file and helpers live (e.g. `src/lib/bookLadder.ts`), and splitting the pop-up into its own component.
- How the reading ladder wraps on a narrow screen (series groups wrap as whole groups).
- Tests in `src/lib/__tests__`: rung order per subject, next and jump 2 within a series and across series, Super Phonics 5 → Science of Reading 1, the last rung (no next), a book not on any ladder, a rung with no book, neighbour selection at Lily and Snapdragon.
