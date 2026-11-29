# Class plans: one screen for pacing — design

Talked through with Kyla, 29 Nov 2026. Layout C ("fold grades away") of the three mockups; approach 1 (turn the Year plan into the new Class plans).

## Why

"Two screens is confusing, teachers should only need one." Kyla assigns the books; each teacher works out pacing that suits their class by dragging. Today pacing lives on two screens (Year plan, Class plans) that edit the same rows, and Class plans shows one grade at a time although a teacher teaches one class at every grade (Kyla is Snapdragon G1–G5).

The whole Curriculum page is also being used to plan **2027–2028** now, and every tab opens on the current year, so the year has to be changed on each tab.

## What success looks like

- A teacher opens Curriculum → Class plans and sees their class, all five grades, for the year being planned, with no other tab needed to pace.
- Books Kyla assigned wait in a sidebar; the teacher ticks units, adds them to the plan, and drags to fill the term.
- A teacher can add a book that is not a publisher book (Snapdragon G5's novel study, *A Wolf Called Wander*) and plan it the same way.
- A teacher can see how other classes are pacing the same book.

## Goals

1. **One pacing screen.** The Year plan tab goes. Its timeline becomes Class plans. The old one-grade Class plans screen is deleted.
2. **All grades of one class, folding.** One class at a time (teachers open on their own class; admin and head teachers pick any). Each grade is a section that folds to a one-line summary (small colour strips of its books across the year) and opens to a lane per book. Any number can be open. Which grades are open is remembered per browser.
3. **Year / Spring / Fall zoom.** Year shows spring then fall across the width (no sideways scroll, short unit labels as now). Spring or Fall shows that half only, with week dates and full unit names. Same lanes, same dragging.
4. **Sidebar of assigned books.** Grade chips G1–G5 at the top; under the picked grade, each book assigned to that class and grade for the year, folding, listing its units with checkboxes. Units already on the plan are shown crossed out and cannot be ticked. **Add N units to the plan** puts the ticked units on. School Links count as units here but not in unit counts (see the 29 Nov count fix).
5. **Dragging, as the Year plan does today:** drag a book's end to stretch or squeeze the whole book (units share the time evenly); drag the line after a unit to lengthen it (later units move along); drag a unit bar to move just that unit (it keeps its length, the unit before fills the gap, later units stay put). First unit of a book does not move.
6. **Clicking a unit opens its details panel** (from today's Class plans: summary, lessons, objective bank, files, CCSS, Done tick), now also holding the **review weeks** choice after that unit (None / ½ / 1 / 2) and **Take off the plan** (the unit goes back to the sidebar unticked). Clicking a review block opens the same review choice with its Remove button (built 29 Nov).
7. **Level-test markers** (dashed lines tagged with the unit each book is on) and **holiday weeks** (hatched, not counted) stay, across every open grade. Weeks before a semester's **Curriculum starts** date (Settings, built 29 Nov) count as no teaching weeks.
8. **Other classes on my books.** A switch in the top bar. On, each book lane gets a thin dashed row under it per other class and grade that has the same book in the same year (for example "↳ Daisy G2"), drawn from their pacing, read-only. Off by default.
9. **Teachers add their own books.** **+ Add a book** at the foot of the sidebar, for everyone. Fields: title (*A Wolf Called Wander*), kind (Novel study, Reading, Grammar, Phonics, Speaking, Writing, Other → the series and strand), term (Spring, Fall, Whole year), and its parts one per line (`Week 1 · Ch 1 Pack, 2 Watch`), each starting at 1 week. Saving creates the book on the Bookshelf for everyone, assigns it to the class and grade the teacher was looking at, and leaves its parts in the sidebar, unticked. No approval. The Activity log records "<teacher> added <book>". Lessons and objectives can be added later on the Bookshelf.
10. **Who edits.** Teachers change pacing for their own class (`currentTeacher.english_class`), every grade. Admin and head teachers change any class. Teachers add books (goal 9) and assign them only to their own class. A teacher-added book can be edited on the Bookshelf by whoever added it, admin and head teachers; publisher books stay admin and head teacher only.
11. **One year for the whole page.** The Curriculum page has one year picker shared by every tab. It opens on the newest academic year that has semester dates in Settings (so once 2027–2028's semesters exist, everything opens there). Changing it on one tab changes it on all.
12. **Assigning stays with Kyla, on Books by class.** Assigning a book creates the placement with **no units on it**; they appear in that class's sidebar. Books by class keeps its grid and gains the Year plan's **last year's book and suggested next book** per class and grade (classes move up a grade in March, so G3 looks at last year's G2; G1 at last year's G1), with the suggested book one click to assign.
13. ***A Wolf Called Wander* as a book file.** Claude writes `scripts/catalogue/books/novel-study-a-wolf-called-wander.json` from Kyla's proposal PDF (Desktop, "A Wolf Called Wander Grade 5 Novel Study Proposal.pdf"): series "Novel study", 10 units of 1 week ("Week N · Ch A Name, B Name"), each with its four classes as lessons (title = lesson focus, notes = the timed activities) and objectives drawn from the unit goals and that week's skills. Kyla loads it from Update the books and assigns it to Snapdragon G5, spring.

14. **Books follow on.** Books on the same subject line of a grade run one after another: a book starts where the book before it on that line ends (its last unit and review weeks), in the order they were assigned (`created_at`). The first book on a line starts at its term's first teaching week (after the curriculum start date). Moving, stretching or shortening a book moves the books after it on that line. Example: Into Reading 1 M9–M10 for the first weeks of spring, then Into Reading 2 from where it ends; or a second novel after the 10-week novel study.

## Non-goals

- The full-screen meeting view (Present) is dropped, not moved.
- No teacher-only copies of a plan: there is still one plan per class, grade, book and term.
- No reordering units out of book order by drag (slide moves a unit in time, not in sequence).
- All classes this week and the Bookshelf are unchanged apart from goals 10–11.
- Lesson Plans is untouched.

## Anti-goals

- Anything a teacher has to learn a second screen for. If it is about pacing, it is on Class plans.
- Red alarms for being behind (pace stays grey, as decided 8 Nov).
- Losing plans already made: existing placements with units on them keep them exactly.

## Constraints

- No Supabase env locally (verify with `next build` and unit tests; Kyla checks live).
- Curriculum tables are open to every signed-in user (RLS `USING (true)`); permission is in the UI.
- `curriculum_books` has no creator column. Goal 10's "whoever added it" needs one: `supabase/migration-curriculum-book-creator.sql` adds `created_by UUID REFERENCES teachers(id) ON DELETE SET NULL`. Until it is run, teacher-added books save without it and only admin and head teachers can edit them on the Bookshelf (adding still works). SQL goes inline in chat for Kyla.
- `createPlacement` / RPC `curriculum_create_placement` already accept an empty unit list (`COALESCE(p_rows, '[]')`).
- Units sit end to end within a placement; there are no gaps except review weeks. Today every placement starts at its term's first teaching week (`viewShift`); goal 14 changes where a placement starts, with no database change.

## Approaches

1. **Turn the Year plan into the new Class plans (chosen).** `YearPlanView` already shows one class, every grade and book across the year, with stretch, unit-line drag, single-unit slide, review weeks, level-test pins, holidays and the curriculum start. Add folding, the sidebar, the zoom, other classes, the details panel and teacher permissions; remove assigning, last-year columns and Present; delete `ClassPlanView`. Trade-off: admin-only parts are woven through it and must come out cleanly.
2. Grow today's Class plans into it: stack five grades in `ClassPlanView` and port the Year plan's dragging. More rewriting, and the newest drag code would be copied into an older screen.
3. A new screen from shared parts, keeping both old ones until it works. Tidiest, slowest, and three screens for a while.

## Decided with Kyla

- Layout C; Year / Spring / Fall zoom; sidebar with unit checkboxes and Add to the plan.
- Teachers set pacing by dragging; Kyla assigns books.
- Level-test markers and review weeks on Class plans; last year's book and the suggested next book on Books by class; Present dropped.
- The novel study is a book like any other; teachers can add books themselves.
- Default year: the one being planned (2027–2028 now), not changed per tab.
- Books on the same subject line follow on, in the order assigned (29 Nov: "Yes, follow on").

## Calls made by Claude (Kyla can overturn)

- **Where added units go:** into the book's own order. A unit that comes before units already on the plan is inserted at its place and pushes the later ones along; otherwise it goes on the end. Length = the unit's suggested weeks.
- **Default year rule:** newest academic year with any semester start date in Settings; falls back to the active semester's year. Shared state lives in `CurriculumView`, not in the browser.
- **Remembered per browser:** which grades are open, the zoom, and the other-classes switch.
- **Class picker:** teachers see only their own class by default but can look at any class read-only (as the Year plan does today).
- **Old hash `#year`** opens Class plans.
- **Teacher-added book's series:** an existing series of that name is reused; "Novel study" is created on first use (strand reading, kind sequence, colour plum). `level_number` is empty; the title is the novel's.
- **Parts box parsing:** one part per non-empty line, trimmed; duplicates get " (2)". Max 60 parts.
- **The details panel** replaces the Year plan's click-for-review popover; review blocks still open the small popover.
- **Other classes rows** show only placements in the same academic year with the same `book_id`, sorted by class then grade, at most 6 per lane.

- **Lanes are per subject, not per book** (as the Year plan draws today): a grade's Phonics, Reading, Speaking… lines, a spring book and a fall book side by side on one line. The other-classes dashed rows go under the subject line, one per other class and grade per book on that line.
- **Books by class after the change:** keeps assigning (book + term, no unit checklist), changing a book's term, removing a book from a class, copying another grade's books, and the aim date. The unit editing in its card (lengths, reorder, add or drop units, From…to range) goes; that is Class plans' job now. **Reset to suggested lengths** moves to Class plans as an action on a book (click the book's name in the lane label).
- **Aim dates** stay drawn on Class plans (flag and "N wk after it", grey), set on Books by class.
- **Done tick** in the details panel stays read-only, as today. Writing it is not part of this work.
- **Into Reading in the sidebar:** stories grouped by module, with a tick per story and one per module (the StoryPicker shape). A bar is a module; clicking it opens a panel listing its stories, each with Take off the plan; the panel's Take off removes the whole module. Stories still do not slide or resize by their own line (as today).
- **Novel books in the book files:** a file with an empty level is matched by series **and title** (`planBook` in `src/lib/catalogueUpdate.ts`), so it never replaces another novel in the same series. If a teacher already added the same novel by hand, the file updates that book in place, keeping its plans (units matched by title, as for every book update).
- **All classes this week** keeps showing the current week of the current year; the shared year applies to Class plans, Books by class and the Bookshelf. Its "Open plan" links set the shared year and open that grade's section.

- **Follow-on and terms:** a spring book follows earlier spring or whole-year books on its line; a fall book starts at the first fall teaching week unless a book on its line (a whole-year one, or one that ran past spring) is still going, then it follows that. A book whose start is pushed past its term shows the existing red overflow.
- **Order on a line** is the assignment order; changing it is not in this round (remove and assign again).

## Left to the builder

- How to split `YearPlanView` (≈600 lines) into the timeline, the sidebar and the panel.
- The summary strip's exact look when a grade is folded.
- Keyboard access for slide (arrow keys on a focused bar are welcome, not required).
- Tests: pure helpers (insert-in-book-order, default year, parts parsing, other-classes selection) in `src/lib/__tests__`.
