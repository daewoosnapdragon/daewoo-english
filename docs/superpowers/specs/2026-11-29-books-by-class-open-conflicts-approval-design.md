# Books by class: open to everyone, conflict flags, approval per class — design

Talked through with Kyla, 29 Nov 2026.

## Why

Kyla wants teachers to place their own classes' books on Books by class rather than doing it all herself. With everyone editing, two things need watching: classes that clash with the classes around them, and knowing which classes Kyla has signed off. Conflicts are things to talk about, not to forbid; approval is Kyla's sign-off and must not stay "approved" once something changes.

## What success looks like

- Any teacher opens Curriculum → Books by class and places, copies, changes or removes books for any class.
- A book chip that clashes with a neighbouring class, or with last year, carries a small amber flag; hovering says why.
- Kyla presses **Approve** on a class's row; it shows ✓ Approved. If anyone then changes that class's books, the row shows "Changed since approved" and what changed, and Kyla can approve again.

## Goals

1. **Everyone can edit.** The Books by class tab shows for every signed-in teacher (today it is hidden unless admin or head teacher). Every control on it (+ Place and the ladder pop-up, Copy, the placement card's term, aim date and Remove) works for everyone, for every class. The Bookshelf's own rules are unchanged.
2. **Conflict flags** on Books by class chips, for the year shown, computed per subject (strand) with the ladder (`src/lib/bookLadder.ts`). Neighbours are the classes either side in `PLACED_ENGLISH_CLASSES` (Lily, Camellia, Daisy, Sunflower, Marigold, Snapdragon), same grade, same year.
   - **Same book as a neighbour:** flagged for Easy Reading, Rich Reading, Wonderskills Reading and Novel study. Never flagged for Hand in Hand, Super Phonics or Science of Reading (Kyla: those are shared on purpose).
   - **Into Reading:** the same book is fine; flagged only when a neighbour at the same grade has **overlapping modules** of the same book (both have M3). No modules on either side: not flagged.
   - **Out of order:** a class on a **harder** book than the class above it, or an **easier** book than the class below it, on the same ladder track (by rung position). Books on different tracks (Super Phonics vs Science of Reading) or not on a ladder are not compared. Where a class has more than one book on a track, compare the hardest of each.
   - **Going backwards:** a class on an easier book (same track) than its hardest book on that track last year (the existing `lastYearFor`: grade below; G1 compares nothing, as G1 is a new class).
   - A flag is an amber mark on the chip; the chip's hover text lists each reason in plain words ("Daisy G3 is on an easier book: Rich Reading Basic 2", "Same book as Lily G3", "Same modules as Daisy G2: M3–M4", "Easier than last year's Rich Reading Basic 3"). Flags never block saving. The ladder pop-up shows the same reasons next to the chosen books before Assign.
3. **Approval per class.** One approval covers one class's row (all five grades) for one academic year.
   - Only Kyla approves: the **Approve** button shows for the accounts `canSeeAdminJobs` allows (`src/lib/adminAuth.ts`: the admin account and the Snapdragon teacher, i.e. Kyla). Everyone sees the approval state.
   - Pressing Approve saves a **snapshot** of the class's books for the year: for each grade, each master placement's book, term, and (for an anthology) its modules (`planModules`). If any conflict flag touches the class, it asks "Approve anyway?" first.
   - On every load the current list is compared with the snapshot. Equal: the row shows **✓ Approved · {name} · {date}**. Different: **Changed since approved** with the differences ("G3: + Rich Reading Basic 3 (spring), − Rich Reading Basic 2 (spring)", "G1: Into Reading 1 modules M1–M8 → M1–M10", "G2: Hand in Hand 2 spring → year") and the Approve button again. No approval: Approve (Kyla) or nothing (others).
   - Dragging pacing on Class plans does not change the snapshot (weeks are not in it). Adding or removing Into Reading stories that changes the module list does.
   - Kyla can withdraw an approval (a small "Unapprove" beside it).
4. **Activity log** records approvals and withdrawals ("Approved Camellia 2027–2028"), as other curriculum actions are logged.

## Non-goals

- No blocking or forced order; flags are advice.
- No per-grade approval, no approval for teachers, no notification to Kyla when something changes (she sees it on the page).
- Class plans, All classes this week and the Bookshelf are unchanged.
- No change to Supabase policies (tables are open to every signed-in user, as today).

## Anti-goals

- An "Approved" row whose books have changed since. (Approach A exists to make this impossible.)
- Flags on shared-on-purpose books (Hand in Hand, Super Phonics, Science of Reading).
- Red alarm colours; flags are amber and quiet.

## Constraints

- One new table, SQL pasted by Kyla inline in chat: `curriculum_class_approvals (id uuid pk, english_class text, academic_year text, snapshot jsonb, approved_by uuid references teachers(id) on delete set null, approved_by_name text (shown on the approval line without a teachers lookup), approved_at timestamptz default now(), unique (english_class, academic_year))`, open policy like the other curriculum tables. Before it is run, Books by class works as now and the Approve button is replaced by the app's usual "needs a database update" note (`needsUpdate`).
- No Supabase env locally: verify with unit tests, `tsc` on touched files and `next build`.

## Approaches

- **A. Snapshot and compare (chosen, 29 Nov: "a").** Approve stores the class's list; every load compares. Catches changes from any screen (Books by class, the ladder pop-up, Copy, Class plans' Into Reading stories) and can say what changed. One new table.
- B. Every save clears the approval. Simpler to explain, but any save path missed leaves a stale approval, and it cannot say what changed.

## Calls made by Claude (Kyla can overturn)

- "Per class" means the whole row (all grades) for the year.
- Only the admin account and the Snapdragon teacher can approve; head teachers and teachers cannot.
- Approve with conflicts asks "Approve anyway?" rather than refusing.
- Pacing (weeks, review weeks) is outside the snapshot; Into Reading modules are inside it.
- Out-of-order compares the hardest book per track; going-backwards compares against last year's hardest on the same track.
- An "Unapprove" exists for Kyla.

- **Terms in same-book and module checks:** two placements clash only when their terms overlap (spring with spring, fall with fall; whole year overlaps both). Lily on Basic 2 in fall after Daisy had it in spring is not flagged.
- **Out of order and going backwards** compare each class's hardest book per track across the whole year, ignoring terms. A neighbour with no book on that track, or no neighbour (Lily below, Snapdragon above), compares nothing. Into Reading and Novel study take part: Kyla's ladder puts them after Wonderskills Master. Retired books still compare (by their rung).
- **Who can edit:** every signed-in account, whatever its role or class. Only the Books by class paths lose the admin/head-teacher gate; the Bookshelf keeps its own.
- **Snapshot contents:** per grade, each master placement's book id, term and module list, plus the book's display name at the time (for the difference lines; equality is by id, term and modules). An empty grade snapshots as empty, so a later book there shows as a change. A row with no books at all can still be approved.
- **Approvals load for the year shown only;** other years are not shown.
- **"Approve anyway?"** appears when any chip in the class's row carries a flag, including a flag raised because of a neighbour.

## Left to the builder

- Where the conflict and snapshot logic lives (pure helpers in `src/lib`, unit-tested: each conflict kind, the shared-book exceptions, Into Reading module overlap, cross-track no-compare, Lily/Snapdragon edges, G1 no going-backwards, snapshot equal/different and the difference lines).
- The exact look of the flag mark and the approval line, within the grid's existing style.
