# Report card: tighter spacing so long comments print readably

## Why
Long teacher comments print too small. The card is one fixed A4 page and the
comment's size is set automatically to fill whatever room is left, down to
8px. Ju Ahn Kang's Fall 2026 comment (about 330 words) printed at 9px
(about 7pt). The card must never run onto a second page, and nothing else on
it should become hard to read either.

## Goals
- A long comment prints at a comfortable size: Ju Ahn's goes from 9px to
  about 13.5px (10pt).
- Labels, names, comparison rows and the grading scale keep their text sizes.
  Mostly empty space shrinks; only the three largest items (the title, the
  overall grade ring and the big percent in each score box) get slightly
  smaller.
- Still exactly one page per student, in single and batch printing.

## Non-goals
- No manual comment-size setting. With the extra room, the automatic size is
  readable, so we dropped the original idea of a per-student override.
- No change to which sections appear, to the progress report, or to the
  on-screen report card in the app. Only the printed card, and the print
  preview that is built from it, changes.
- No warning in the editor about comment length.

## Anti-goals
- The comment gets cut off, or the card spills onto page 2.
- Labels, names or the grading scale get smaller text to make room.

## Approaches considered
Compared in a prototype with Ju Ahn's comment printed on A4:
- **A. Today:** comment prints at 9px.
- **B. Tighter spacing (chosen):** same sections, same text sizes, less empty
  space. Comment prints at 13.5px.
- **C. Class average inside the score boxes:** drops the comparison chart and
  puts a bar and the class average in each score box. Comment prints at 15px.
- **D. One score table:** score boxes and comparison become one table.
  Comment prints at 13.5px.

The user picked B: the card keeps its familiar look, and it already gets the
comment to a comfortable size.

## The change (printed card only: `reportCardHtml` in `ReportsView.tsx`)
Spacing values come from the approved prototype
(`report-card-comment-size.html`, variant `tight`):
- Header band: padding 18px → 12px; title 22px → 20px; logo circle
  52px → 46px.
- Student info: band padding 14px → 8px; cell padding 5px → 3px; overall ring
  104px → 84px (letter 27px → 24px, percent 13px → 12px).
- Academic performance: band padding 18/22px → 10/12px; score boxes shorter
  (padding 14px → 8px), with the percent and letter on one line (23px and
  15px).
- Class comparison: band padding 16/14px → 9/8px; row padding 6px → 2.5px;
  bar height 15px → 12px.
- Teacher's comment: band padding 18px → 10px; comment box padding
  16/18px → 12/16px.
- Grading scale: band padding 14px → 8px; tighter gaps; footer line margins
  14/10px → 7/6px.
- The auto-fit script stays as it is (grows the comment to 24px at most,
  shrinks it to 8px at least, keeps a safety margin).

## Decided by Claude
- The tighter spacing applies to every card, not only those with long
  comments, so a whole class's cards look the same.
- The few text-size trims (title, overall ring, the percent in the score
  boxes) are as in the prototype the user approved.

## Left to the builder
- Whether to keep the N/A and "no grade" score boxes the same height as the
  graded ones.
- Checking a single print and a batch print (with and without the comparison
  hidden) still fit on one page each.
