# Lesson Plans from the plan: the month panel — design

Talked through with Kyla, 29 Nov 2026. Prototypes at `.superpowers/brainstorm/31279-1795944471/content/` (drop-prototypes.html: A pop-up chosen; self-made-units.html: A "+ My own unit" chosen).

## Why

Kyla's dream workflow: books are assigned, teachers set their pacing on Class plans before the semester, and when the month's lesson plans come due, the plan is already there to pull from instead of typing every row and every "Students will" line from scratch. "I need it to be very easy. The teachers are not tech savvy. They need it to be super easy to look at and figure out what needs to happen and not too finicky."

An earlier tray (8 Nov) was rejected: too much in the sidebar, finished stories still listed, too many parts. This panel is one kind of thing (units), only what is due, gone once placed.

## What success looks like

- A teacher opens December for Snapdragon G3 and sees, beside the calendar, the units due this month for that grade, book by book, in plan order.
- They drag a unit onto a day. A small pop-up asks which "Students will" lines to use (or they write their own). The row lands in the day, worded as rows are today, and prints for parents unchanged.
- A unit they made up themselves ("Debate: Claims and Evidence") is added from the panel in a few seconds and then works exactly like a book's unit.
- Nothing already written changes. December's finished plans look the same after this ships.

## Goals

1. **The panel.** On Lesson Plans, beside the month, for the class and grade shown: **Due in {Month}**. Books of that class and grade for the year (the same books Class plans shows), each a group with the book's colour bar, each unit a card: badge (Unit 6 / M4 W1 / the SoR pattern), name, and a counter **n of N days**. Order: plan order, from where the class is (the anchoring Class plans uses: `findAnchors` and `drawLine` in `src/lib/classDrift.ts`). Live cards are the units whose drawn weeks touch the month; units after them sit greyed at the foot of their book as **coming next**, still draggable (for a class running ahead). Units fully placed fade and drop to the bottom of their book; a **Show placed** toggle hides them. The panel follows the grade picker and stays scrolled to the first unplaced unit.
2. **Days.** A card's N is its drawn weeks × the days that book is taught per week: last planned week's pattern for that book (`bookPattern` in `src/lib/lessonSync.ts`), else the grade's school days per week (5 minus the no-class weekdays in `scheduleRules`). n counts this unit's linked rows in **any** month, so a unit that had 3 days in November shows **2 days left** at the top of December (carry-over).
3. **Drag and drop.** Drag a card onto a day; the day lights up; a ghost of the card follows the pointer. Days off (calendar days off and field trips for the grade, no-class weekdays) are hatched and refuse drops. **Click-to-place** as well: click a card, then click days; click the card again or press Esc to stop.
4. **The pop-up (A).** On drop, a small window anchored beside the day: the unit's name and the date, the unit's objective-bank lines as checkboxes (first one ticked), a box "…or write your own", **Cancel** and **Add to {Day}**. Enter adds, Esc cancels. Add writes a linked row to the day (`linkedRow`: the book as the subject label, the unit's name as the words, `unit_id` and `placement_id`) and appends the ticked and written lines to the day's **Students will** with `addObjective`. A unit with no bank shows "No lines yet for this unit. Write one below; it will be offered again on the next day."
5. **Your own line is kept** for that unit: a line written in the pop-up is offered as a chip on that unit's later days (stored on the unit's objective bank for that book, source 'teacher', visible on the Bookshelf like any bank line).
6. **Undo.** Every drop shows a small toast with **Undo** that removes the row and the objective text it added. **×** on a placed row (hover) takes the row off and the counter steps back; the Students will line is left as it is (the teacher may have edited it).
7. **+ My own unit** at the foot of the panel: name, **how long** (½, 1, 1½, 2, 3 or 4 weeks; the card then shows it in days), optional Students will lines (one per line), **Add**. Stored as a unit of the class and grade's own book **My units** for the year (kind Other, term = the half the month shown falls in, else year), created through the same path as Class plans' + Add a book (`addOwnBook`) the first time and added to that book (a unit plus a pacing row at the end of its plan) after that. Shared by everyone who teaches that class and grade; the word "book" never appears in the panel. It paces on Class plans on its own line like any book.
8. **Nothing existing changes.** The panel only adds rows when a teacher drops or clicks. It never edits, re-links, re-words or removes rows it did not add, never backfills links on typed rows, and never writes on load. Copy last week, Move a day, printing and the parent calendar are unchanged. December 2026's finished plans stay as they are.

## Non-goals

- Fill-the-week or fill-the-month in one drag or one button (ideas 2–3, not chosen).
- "Same as last time" pre-ticking and number-key shortcuts (ideas 1 and 4, not chosen); Enter and Esc still work.
- Plan this week for all grades (later).
- Lesson-level cards: a day gets a unit; the lesson picker on the row stays as today for teachers who want it.
- Any change to Class plans, Books by class, Bookshelf or the parent print.

## Anti-goals

- Anything that alters a plan a teacher already wrote.
- A panel that lists everything: it shows what is due, then "coming next", then faded placed units, nothing else.
- Counters or pace warnings beyond "n of N days" on a card.

## Constraints

- A day's plan is one `parent_calendar` row: `{ subjects: [{ label, content, unit_id?, lesson_id?, placement_id? }], objective, notes }`. **Students will is per day, not per row** (`objective`), so the pop-up's lines append to the day's line with `addObjective`.
- Writes go through the existing stale-write check (`writeDays` in LessonPlanView: a day changed elsewhere since load is not overwritten and is reported).
- Books for the panel come from `useClassBooks` / `classBooks` (placements, pacing, units, lessons, resources, objectives for the class and grade and month). Anchoring needs the class's linked rows for the year and taps (`fetchLinked`, `fetchTaps`) and the year's weeks and holidays, as Class plans loads them.
- Writing a teacher's line into the bank needs the objectives table (`curriculum_unit_objectives`, migration already given to Kyla on 8 Nov); if a write fails the row is still added and the line is just not remembered.
- No Supabase env locally: unit tests for the pure parts, `tsc` on touched files, `next build`.
- Lesson Plans is English-only (Kyla, 8 Nov): no Korean strings needed on this page.

## Approaches

- **1. From the plan, as it slides (chosen, 29 Nov: "1").** The panel reuses Class plans' anchoring, so "due this month", carry-over and fading agree with Class plans.
- 2. Just the next units, in order, with no month window. Simpler; loses the link between pacing and the month.

For self-made units: **A, + My own unit in the panel (chosen)** over B (make a typed row into a unit; clutter risk) and C (loose units outside Class plans; no pacing or carry-over).

## Calls made by Claude (Kyla can overturn)

- The row's words are the unit's name, the subject label the book's name in the teacher's spelling from Settings, exactly as `linkedRow` does today.
- A drop **appends** a new row to the day. It never fills an empty row or replaces a same-book row (goal 8). The same unit may be dropped on one day twice; n counts **days** with a linked row for the unit, not rows.
- Own units are asked for in weeks, not days, because pacing is stored in half weeks; the card shows days like every other card.
- "My units" is one book per class, grade and year, shared by its teachers (one plan per class, as everywhere else).
- The year-wide data the anchoring needs (placements, pacing, linked rows, taps, weeks, holidays) comes from one shared hook extracted from Class plans' load, used by both pages; Lesson Plans keeps its month load for the days themselves.
- "Touches the month": a unit's drawn teaching-week span is mapped to calendar weeks through the year's week list; it is live when any of those weeks has a weekday in the month shown.
- Days per week for N: the latest week in the year, up to the month shown, that has rows for that book and no day off for the grade; count its distinct weekdays with a row; else the grade's school days per week.
- Units a book has that are **not on the plan** (not placed on Class plans) do not appear as cards; the book's group ends with "+ N more not on the plan · add them on Class plans".
- Each drop creates a linked row, so it also moves "where the class is" on Class plans forward. That is intended: planning a unit is the same signal as teaching it.
- Copy last week and Move a day treat panel rows like any linked row (unchanged).
- A unit's days N = drawn weeks × days per week (last week's pattern, else school days); never below 1.
- "Due this month" = the unit's drawn span overlaps the month shown; everything later is "coming next".
- A written line is saved to the unit's bank (teacher source) so it comes back; a failure there is silent.
- × on a row leaves the Students will text alone; Undo (right after a drop) removes both.
- Own units of one teacher for one class, grade and year share one own book named "My units".
- The panel is open by default on months from January 2027 on (a constant in the code), and folded by default on earlier months (so December's finished plans are not even visually crowded); a teacher can open it anywhere.
- Hidden on print.

## Left to the builder

- Splitting the work: a pure helper for the month list (which units are live, N days, n placed, carry-over) with tests; the shared year-data hook; the panel component; drag/click-to-place; the pop-up; undo; the own-unit form and the add-a-unit-to-My-units data function.
- Where the pop-up sits on narrow screens (centre it under ~900px).
- The exact fade and "coming next" look within the page's existing style.
