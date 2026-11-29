# Class plans: a direction, not a schedule — design

Talked through with Kyla, 29 Nov 2026.

## Why

Class plans let teachers drag units in half-week steps. That is fine for making the plan, but nobody teaches to it exactly: a unit takes less time or more, field trips and events take days, and the calendar's trips arrive only about two weeks before each month's lesson plans are due. Kyla: "We just need a plan so everyone knows where we're going, but we don't need something this precise." When a class drifts, "the rest of the plan sliding later makes the most sense", the teacher is the one who notices, and nothing may be fiddly: "if it is hard to use teachers will not use it."

She also found that Into Reading bars cannot be dragged at all on Class plans: "all need to be editable."

## What success looks like

- Class plans read as whole weeks, "Week 1, Week 2 …", with no half-week ticks and no counters or predictions.
- When a class is behind or ahead, the plan from where the class really is onward slides to start there, and nobody has to redo it.
- Most weeks nobody touches anything: Lesson Plans already say which unit is being taught, and the plan follows.
- Every bar, Into Reading modules included, can be dragged like any other.

## Goals

1. **Whole weeks.** Dragging a bar's end, the line between units, or a whole bar snaps to whole weeks (today: half weeks). Existing half-week lengths stay as they are until someone drags them; nothing is rewritten silently. Into Reading is drawn and dragged by module; a module's stories share its weeks evenly.
2. **Week labels.** The header shows **Week 1, Week 2 …** per term, counting teaching weeks only (holiday weeks and the weeks before the curriculum start date stay hatched and unnumbered). The Monday's date shows on hover. Year view keeps short labels if space is tight.
3. **No counters.** No "stories left", "at this pace", or other predictions on Class plans or Lesson Plans (Kyla: too limiting).
4. **The plan slides from where the class is (approach C: both).**
   - **From Lesson Plans, automatically.** The latest unit of a book that has a linked lesson-plan row (a row whose `unit_id` is on that placement) is where the class is. Its bar is drawn starting in the week of its first linked row; the units after it follow at their lengths. Units before it keep where they were. Lesson plans written ahead count (they are the teacher's nearer plan). Nothing is saved: this is how the plan is drawn.
   - **One tap, when Lesson Plans are silent.** In the unit (or module) panel: **We're on this now**. It records that this class is on that unit this week; the plan draws from it exactly as for a linked row. Visible and usable by whoever can edit that class's plan.
   - **Which wins:** whichever of the two puts the class on the later unit of the book; equal units, the later week.
   - The slide is per book (placement). Books after it on the same subject line follow on as they do today (follow-on starts move with it).
   - The slid part is drawn normally; the original planned position is not drawn (no ghost bars), to keep it quiet. A small grey note in the unit panel says why it moved ("From Lesson Plans, week of 14 Dec" / "Set by Kyla, 29 Nov").
5. **Every bar editable.** Into Reading modules can be slid (whole module) and stretched (the line after a module), like units. Stories inside a module stay as they are in the panel (taken off there, not dragged).
6. **Calendar.** As today: a week with three or more days off or trips for the grade is a hatched no-teaching week and bars flow past it. Single days do not move anything.

## Non-goals

- Feeding Class plans into Lesson Plans (Next, Plan this week for all grades). A later piece; this round is about the plan following reality.
- Alerts, red, "behind" badges, or notifications to Kyla.
- Changing All classes this week (it reads placements as before; it may be told about anchors later).

## Anti-goals

- Precision teachers must maintain. If keeping the plan right takes more than the occasional tap, it failed.
- A plan that jumps around because someone else opened a page (no writes on view).

## Constraints

- No Supabase env locally: verify with unit tests, `tsc` on touched files and `next build`.
- Lesson-plan rows live in `parent_calendar` (`date, english_class, grade, content`), subject rows may carry `unit_id`, `lesson_id`, `placement_id` (`src/lib/lessonSync.ts`, `src/lib/lessonSyncData.ts`). Reading them for the shown class's five grades for the year is new for Class plans.
- "We're on this now" needs one small table (SQL inline in chat for Kyla), e.g. `curriculum_class_anchors (placement_id, unit_id, week_monday, set_by, set_by_name, set_at)`, one row per placement (latest replaces). Until it is run, the tap shows the usual "needs a database update" note; the automatic slide works without it.
- Class plans today: `src/components/curriculum-planner/ClassPlanView.tsx` (timeline, drags via `moveUnits` / `moveBoundary` in `src/lib/yearPlan.ts`, follow-on via `followOnStarts` in `src/lib/classPlan.ts`, Into Reading as module bars with drags disabled for anthologies), `UnitPanel.tsx`.

## Approaches

- A. Lesson Plans move it automatically only. No extra step, but silent plans never move.
- B. One tap only. Simple, but a step teachers must remember (close to the "we're here" pin dropped on 8 Nov).
- **C. Both (chosen, 29 Nov: "C: Both").** A does it most weeks; B covers what Lesson Plans don't show.

## Calls made by Claude (Kyla can overturn)

- The slide is drawn, not saved, so opening a page never changes anyone's plan; dragging still saves lengths as today.
- Lesson plans written ahead count as where the class is.
- No ghost of the original plan.
- Week numbers count teaching weeks only, per term.
- Existing half-week lengths are left alone until dragged.
- Who can tap: the same people who can edit that class's Class plans today.

- **The unit before the anchor stretches or shrinks to meet it** (the class spent longer, or less, on it). Units before that keep their places. If the class is so far ahead that earlier units would run past the anchor, they are cut off at the anchor week. All of this works on plan rows (stories for Into Reading), so a module drawn from its stories moves the same way.
- **The anchor bar's start is fixed by where the class is.** Its end and the units after it drag as usual (lengths are saved, as today). To move the start, tap We're on this now on another unit, clear the tap, or change Lesson Plans.
- **"Where the class is" from Lesson Plans** is the furthest unit in book order with a linked row, using the earliest date it is linked. Going back to review an earlier unit does not pull the plan back. Only rows dated up to six weeks after today count, so a stray link far ahead cannot drag the plan. Rows are matched to a book by their `placement_id`, else by `unit_id` among that class and grade's books for the year. One read per view: the class's lesson-plan rows for the academic year shown.
- **The tap against Lesson Plans:** the tap is a correction. It wins over linked rows dated in or before its week; rows dated after its week win (the class has moved on). The panel shows **Clear** beside a tap; clearing returns to Lesson Plans.
- **Follow-on and overflow:** a slid book ends at the anchor plus the lengths after it. Books after it on the line follow on from there, and a book pushed past its term shows the existing red overflow. The term end is not a wall, as today.
- **Week numbers** restart at Week 1 each term. Holiday weeks and weeks before the curriculum start date are not numbered. A slid bar starts on the anchor week's Monday.
- **Into Reading drags:** sliding a module moves all its stories. Stretching the line after a module spreads the change evenly across its stories, no story below half a week.
- **The tap table:** `curriculum_class_anchors (placement_id uuid primary key references curriculum_placements on delete cascade, unit_id uuid, week_monday date, set_by uuid references teachers on delete set null, set_by_name text, set_at timestamptz)`, open policy like the other curriculum tables. Clear deletes the row.

## Left to the builder

- The pure function that re-anchors a placement's bars (unit order, lengths, anchor unit + week) and its tests: anchor later, earlier, first unit, last unit, anchor past the term end (existing red overflow), anthology modules, follow-on books.
- How to read `parent_calendar` for five grades efficiently (one ranged read per grade or one query by class).
- Module drag mapping onto story rows (`moveUnits` over the module's row range; stretch spreads across its stories).
