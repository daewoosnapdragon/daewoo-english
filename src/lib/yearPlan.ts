import { splitUnitTitle } from '@/lib/curriculumCore'
import { addDays, mondayOf, termDates, weekList, type CurriculumPlacement, type SemesterLike, type Term, type YearWeeks } from '@/lib/curriculumPacing'

// ─── Year plan: the pure parts of dragging a book on the timeline ──────────
// On Class plans each edge moves one thing: a book's end grip stretches or
// squeezes only its last bar (tradeBars/growBar/slideBar/pullEnd below), the
// line between two bars trades time between those two, and a slid bar keeps
// its length while the bars either side give or take the time, so the bars
// after and the book's end stay put. A bar's units share its change in steps:
// whole weeks (an Into Reading story may be half a week), none below its floor,
// as setPacingWeeks stores them in half weeks. Edges snap onto the semester
// break and the term end (snapDelta). The pointer is read in columns of the
// year view; holiday columns are not teaching weeks, so they are skipped.
// The older helpers (spreadEvenly, moveBoundary, moveUnits) are kept for their tests. See ClassPlanView.tsx.

const half = (n: number, step = 0.5) => Math.round(n / step) * step
/** A unit's floor in a drag: one step, or its length when the drag started if that was already shorter (a half-week unit in a whole-week drag is never grown by it). */
const floorOf = (was: number, step: number) => Math.min(step, Math.max(0, was))

/** `total` weeks shared evenly over `k` units in half weeks (or `step`s): everyone gets the same, the steps left over go to units spread down the list.
 *  `was`: the units' lengths when the drag started. Too little for a step each, a unit already shorter than a step keeps its length and the others
 *  get a step while the total allows (in order), so squeezing never makes the book longer than `total` or than it was. */
export function spreadEvenly(total: number, k: number, step = 0.5, was?: number[]): number[] {
  if (k <= 0) return []
  if (was && Math.round(Math.max(0, total) / step) < k) {
    const out = Array.from({ length: k }, (_, i) => floorOf(was[i] ?? step, step))
    let rest = total - out.reduce((a, x) => a + x, 0)
    for (let i = 0; i < k && rest > 1e-9; i++) { const add = step - out[i]; if (add > 1e-9 && add <= rest + 1e-9) { out[i] = step; rest -= add } }
    return out
  }
  const halves = Math.max(k, Math.round(Math.max(0, total) / step))
  const base = Math.floor(halves / k), extra = halves - base * k
  return Array.from({ length: k }, (_, i) => (base + (Math.floor((i + 1) * extra / k) > Math.floor(i * extra / k) ? 1 : 0)) * step)
}

/** Moves the line after unit `k` by `delta` weeks (in `step`s): that unit gets longer or shorter (never below a step, or below its own length when that was shorter) and the units after it move along, keeping their lengths. */
export function moveBoundary(weeks: number[], k: number, delta: number, step = 0.5): number[] {
  if (k < 0 || k >= weeks.length) return weeks.slice()
  const out = weeks.slice()
  out[k] = Math.max(floorOf(weeks[k], step), weeks[k] + half(delta, step))
  return out
}

/** Slides units `from`..`to` by `delta` weeks, keeping their lengths: the unit before them grows or shrinks to fill, and the
 *  unit after gives the time back (or takes it), so the units after stay where they are. Sliding the last unit moves the book's
 *  end. The first unit stays where the book starts. Moves are in `step`s (half weeks by default); no unit goes below a step, or below its own
 *  length when that was already shorter, so the slide never runs against `delta`. */
export function moveUnits(weeks: number[], from: number, to: number, delta: number, step = 0.5): number[] {
  const out = weeks.slice()
  if (from <= 0 || from > to || to >= weeks.length) return out
  const hasNext = to + 1 < weeks.length
  let d = Math.max(half(delta, step), floorOf(weeks[from - 1], step) - weeks[from - 1])
  if (hasNext) d = Math.min(d, weeks[to + 1] - floorOf(weeks[to + 1], step))
  out[from - 1] = weeks[from - 1] + d
  if (hasNext) out[to + 1] = weeks[to + 1] - d
  return out
}

// ─── Class plans bars: each edge moves one thing ───────────────────────────
// A bar is a unit, or a run of units drawn as one (an Into Reading module, a
// phonics section in Year view), given as [from, to]. Dragging the line between
// two bars trades time between those two; sliding a bar trades it between the
// bars either side; only the book's end grip changes the book's length, and only
// its last bar's. Every other bar keeps its length and place.

/** How a bar's units take a change: in `step`s, none below `min` (or below its own length when it was already shorter). A number is both. */
export type Grain = number | { step: number; min: number }
const grainOf = (g: Grain) => typeof g === 'number' ? { step: g, min: g } : g
const EPS = 1e-9
const tidy = (x: number) => Math.round(x * 1e6) / 1e6

/** How many weeks a bar's units can give before each is at its floor. */
export function barSlack(ws: number[], g: Grain): number {
  const { min } = grainOf(g)
  return ws.reduce((a, w) => a + Math.max(0, w - floorOf(w, min)), 0)
}

/** A change of `delta` weeks shared over a bar's units: a step at a time, round the units starting at the one by the moved edge (`near`), so it is spread evenly;
 *  a part of a step (an edge snapped to the semester break) goes to the unit by the edge. A shrink stops when every unit is at its floor (barSlack). */
export function shareChange(ws: number[], delta: number, g: Grain, near: 'start' | 'end' = 'end'): number[] {
  const { step, min } = grainOf(g)
  const out = ws.slice(), k = out.length
  if (!k || Math.abs(delta) < EPS) return out
  const order = Array.from({ length: k }, (_, i) => near === 'end' ? k - 1 - i : i)
  if (delta > 0) {
    const whole = Math.floor(delta / step + EPS)
    for (let n = 0; n < whole; n++) out[order[n % k]] += step
    const rest = delta - whole * step
    if (rest > EPS) out[order[0]] += rest
    return out.map(tidy)
  }
  const fl = ws.map(w => floorOf(w, min))
  let rest = Math.min(-delta, barSlack(ws, g))
  // Whole steps first, round the units; then what is left from whatever the units can still give, nearest the edge first.
  for (let moved = true; moved && rest >= step - EPS;) {
    moved = false
    for (const i of order) {
      if (rest < step - EPS) break
      if (out[i] - step >= fl[i] - EPS) { out[i] -= step; rest -= step; moved = true }
    }
  }
  for (const i of order) { if (rest <= EPS) break; const t = Math.min(rest, out[i] - fl[i]); if (t > EPS) { out[i] -= t; rest -= t } }
  return out.map(tidy)
}

const okRange = (r: [number, number] | null | undefined, n: number): r is [number, number] => !!r && r[0] >= 0 && r[0] <= r[1] && r[1] < n
const put = (out: number[], from: number, part: number[]) => { part.forEach((x, i) => { out[from + i] = x }) }

/** The line between bar `a` and the next bar `b`, moved `delta` weeks: `a` gets longer and `b` shorter (or the other way), each bar's units sharing their change
 *  (stepA, stepB). The book's length, `b`'s end and every bar after stay put. Neither bar goes below its floors, so the trade stops there. */
export function tradeBars(weeks: number[], a: [number, number], b: [number, number], delta: number, stepA: Grain = 1, stepB: Grain = stepA): number[] {
  const out = weeks.slice()
  if (!okRange(a, weeks.length) || !okRange(b, weeks.length) || a[1] >= b[0]) return out
  const A = weeks.slice(a[0], a[1] + 1), B = weeks.slice(b[0], b[1] + 1)
  const d = delta > 0 ? Math.min(delta, barSlack(B, stepB)) : -Math.min(-delta, barSlack(A, stepA))
  if (Math.abs(d) < EPS) return out
  put(out, a[0], shareChange(A, d, stepA, 'end'))
  put(out, b[0], shareChange(B, -d, stepB, 'start'))
  return out
}

/** A bar's end moved `delta` weeks (the book's end grip on its last bar): only its units change, sharing the change; units before `lo` (where the class has been) keep theirs.
 *  A shrink stops at the units' floors. */
export function growBar(weeks: number[], bar: [number, number], delta: number, step: Grain = 1, lo = 0): number[] {
  const out = weeks.slice()
  if (!okRange(bar, weeks.length)) return out
  const f = Math.max(bar[0], lo)
  if (f > bar[1]) return out
  put(out, f, shareChange(weeks.slice(f, bar[1] + 1), delta, step, 'end'))
  return out
}

/** The book's end grip moved `delta` weeks when the book may run past its term: `bar` is the last bar that can be seen (the one the term-end cut falls in) and `tail`
 *  the units after it, hidden past the term's end. Growing changes only `bar`; shrinking takes the hidden units' slack first, so the book is pulled back inside its term,
 *  then `bar`'s. Units before `lo` keep theirs. `done`: the change actually made (less than `delta` when everything is at its floor). */
export function pullEnd(weeks: number[], bar: [number, number], tail: [number, number] | null, delta: number, step: Grain = 1, tailStep: Grain = step, lo = 0): { weeks: number[]; done: number } {
  const total = (a: number[]) => a.reduce((x, y) => x + y, 0)
  let out: number[]
  if (delta >= 0 || !okRange(tail, weeks.length)) out = growBar(weeks, bar, delta, step, lo)
  else {
    out = weeks.slice()
    let rest = -delta
    const f = Math.max(tail[0], lo)
    if (f <= tail[1]) {
      const T = weeks.slice(f, tail[1] + 1), take = Math.min(rest, barSlack(T, tailStep))
      put(out, f, shareChange(T, -take, tailStep, 'end'))
      rest -= take
    }
    if (rest > EPS) out = growBar(out, bar, -rest, step, lo)
  }
  return { weeks: out, done: tidy(total(out) - total(weeks)) }
}

/** Bar `bar` slid `delta` weeks, keeping its length: the bar before (`prev`) grows or shrinks to fill, and the bar after (`next`) gives the time back or takes it,
 *  so the bars after stay where they are. With no bar after, the book's end moves. With no bar before, nothing slides (the first bar is where the book starts).
 *  The slide stops where `prev` (sliding back) or `next` (sliding on) is at its floors. */
export function slideBar(weeks: number[], prev: [number, number] | null, bar: [number, number], next: [number, number] | null, delta: number, stepPrev: Grain = 1, stepNext: Grain = stepPrev): number[] {
  const out = weeks.slice(), n = weeks.length
  if (!okRange(prev, n) || !okRange(bar, n) || prev[1] >= bar[0]) return out
  const hasNext = okRange(next, n) && next[0] > bar[1]
  const P = weeks.slice(prev[0], prev[1] + 1), X = hasNext ? weeks.slice(next![0], next![1] + 1) : []
  let d = delta < 0 ? -Math.min(-delta, barSlack(P, stepPrev)) : delta
  if (hasNext && d > 0) d = Math.min(d, barSlack(X, stepNext))
  if (Math.abs(d) < EPS) return out
  put(out, prev[0], shareChange(P, d, stepPrev, 'end'))
  if (hasNext) put(out, next![0], shareChange(X, -d, stepNext, 'start'))
  return out
}

/** How far a drag moves an edge: whole weeks (`dt` rounded), unless the edge (any of `edge0`, in teaching weeks) comes within `within` weeks of a target
 *  (the semester break, the term end), when it lands exactly on it, from either side. The closest edge and target win; a target that would move the edge
 *  against the drag (back behind where it started) is skipped. */
export function snapDelta(edge0: number | number[], dt: number, targets: number[], within = 0.75): number {
  const edges = Array.isArray(edge0) ? edge0 : [edge0]
  let best: number | null = null, gap = Infinity
  for (const e of edges) for (const t of targets) {
    if (!Number.isFinite(t) || !Number.isFinite(e)) continue
    if ((t - e) * dt < 0) continue
    const g = Math.abs(e + dt - t)
    if (g <= within + EPS && g < gap - EPS) { gap = g; best = tidy(t - e) }
  }
  return best ?? Math.round(dt)
}

/** A position across the view's columns (0 is the left edge of column 1) as teaching weeks gone by: holiday columns count for nothing. */
export function teachingAtColumn(pos: number, holidays: Set<number>, n: number): number {
  const p = Math.min(Math.max(0, pos), n)
  const whole = Math.floor(p + 1e-9)
  let t = 0
  for (let c = 1; c <= whole; c++) if (!holidays.has(c)) t += 1
  if (whole < n && !holidays.has(whole + 1)) t += p - whole
  return t
}

/** The column (1-based) that teaching week `t` ends in, holiday columns skipped. Past the view's last teaching week it counts on past the last column. */
export function columnOfTeaching(t: number, holidays: Set<number>, n: number): number {
  const cols: number[] = []
  for (let c = 1; c <= n; c++) if (!holidays.has(c)) cols.push(c)
  const k = Math.max(1, Math.ceil(t - 1e-9))
  if (!cols.length) return k
  return k <= cols.length ? cols[k - 1] : n + (k - cols.length)
}

/** The rows (in sort order) whose weeks differ from `weeks`, as patches for patchMasterRows. */
export function changedWeeks(rows: { id: string; sort_order: number; weeks: number }[], weeks: number[]): { id: string; weeks: number }[] {
  return [...rows].sort((a, b) => a.sort_order - b.sort_order)
    .map((r, i) => ({ id: r.id, before: Number(r.weeks), weeks: weeks[i] }))
    .filter(r => r.weeks !== undefined && Math.abs(r.weeks - r.before) > 1e-9)
    .map(({ id, weeks }) => ({ id, weeks }))
}

// ─── Meeting mode ───────────────────────────────────────────────
// Classes move up a grade in March: this year's Daisy G3 is last year's
// Daisy G2, and new G1s arrive. The plan follows the class, not students.

const TERM_ORDER: Term[] = ['spring', 'year', 'fall']

/** Last year's books for a class: the grade below for G2 to G5, last year's G1 for G1; spring, then year, then fall. */
export function lastYearFor(placements: CurriculumPlacement[], cls: string, grade: number, prevYear: string, inStrand: (pl: CurriculumPlacement) => boolean): { grade: number; placements: CurriculumPlacement[] } {
  const g = grade > 1 ? grade - 1 : 1
  if (!prevYear) return { grade: g, placements: [] }
  const out = placements.filter(p => p.is_master && p.english_class === cls && p.grade === g && p.academic_year === prevYear && inStrand(p))
    .sort((a, b) => TERM_ORDER.indexOf(a.term) - TERM_ORDER.indexOf(b.term))
  return { grade: g, placements: out }
}

const SPRING_WEEKS = 20, FALL_WEEKS = 18
/** The nth Monday of a month (month 1-12). */
const nthMonday = (year: number, month: number, n: number) => addDays(mondayOf(`${year}-${String(month).padStart(2, '0')}-07`), 7 * (n - 1))

/** A year's weeks from Settings; a half with no dates is assumed: spring from the first Monday of March for 20 weeks, fall from the fourth Monday of August for 18. */
export function fillYearWeeks(semesters: SemesterLike[], year: string): { yw: YearWeeks; assumed: { spring: boolean; fall: boolean } } {
  const s = termDates(semesters, year, 'spring'), f = termDates(semesters, year, 'fall')
  const cal = Number((s.start || f.start || year).slice(0, 4)) || new Date().getFullYear()
  const springReal = !!(s.start && s.end), fallReal = !!(f.start && f.end)
  const spring = springReal ? weekList(s.start!, s.end!) : weekList(nthMonday(cal, 3, 1), addDays(nthMonday(cal, 3, 1), 7 * (SPRING_WEEKS - 1) + 4))
  const fall = fallReal ? weekList(f.start!, f.end!) : weekList(nthMonday(cal, 8, 4), addDays(nthMonday(cal, 8, 4), 7 * (FALL_WEEKS - 1) + 4))
  return { yw: { spring, fall }, assumed: { spring: !springReal, fall: !fallReal } }
}

const PERIOD_LABEL: Record<string, string> = { spring_mid: 'Spring midterm', spring_final: 'Spring final', fall_mid: 'Fall midterm', fall_final: 'Fall final' }
/** The level tests: the end date of each grading period of the year, in date order. */
export function levelTestDates(semesters: SemesterLike[], year: string): { label: string; date: string }[] {
  return semesters.filter(x => x.academic_year === year && PERIOD_LABEL[x.type] && x.end_date)
    .map(x => ({ label: PERIOD_LABEL[x.type], date: x.end_date as string }))
    .sort((a, b) => a.date.localeCompare(b.date))
}

/** Stories grouped by module ("M7 W1 · …"), in order: the module named from a summary's "Module 7 · Name,"; a story with no module badge is a group of its own. */
export function moduleGroups(items: { title: string; summary: string }[]): { key: string; label: string; from: number; to: number }[] {
  const out: { key: string; label: string; from: number; to: number }[] = []
  items.forEach((it, i) => {
    const m = it.title.match(/^M(\d+)\b/i)
    const key = m ? 'M' + m[1] : it.title
    const last = out[out.length - 1]
    if (m && last && last.key === key) { last.to = i } else out.push({ key, label: key, from: i, to: i })
    if (m) {
      const g = out[out.length - 1]
      const named = (it.summary || '').match(new RegExp(`Module ${m[1]}\\s*·\\s*([^,]+),`))
      if (named && g.label === key) g.label = `${key} · ${named[1].trim()}`
    }
  })
  return out
}

/** Which unit a book is in `t` weeks after it starts: its index, null before it starts, 'done' after its last unit. */
export function unitAt(weeks: number[], t: number): number | 'done' | null {
  if (t <= 0) return null
  let end = 0
  for (let i = 0; i < weeks.length; i++) { end += weeks[i]; if (t <= end + 1e-9) return i }
  return 'done'
}

/** Like teachingAtColumn, but a position past the last column keeps counting weeks, so a book can be dragged beyond the end of the year. */
export function teachingAtColumnOpen(pos: number, holidays: Set<number>, n: number): number {
  return teachingAtColumn(pos, holidays, n) + Math.max(0, pos - n)
}

export interface ClassKeyCtx { key: string; alt: boolean; ctrl: boolean; meta: boolean; shift: boolean; defaultPrevented: boolean; inField: boolean; onGrip: boolean; dialogOpen: boolean; panelOpen: boolean; present: boolean }
/** What a key does on the meeting screen: plain ← → switch class (never with a modifier, in a field, a dialog, on a book's handle or with a form open); Esc leaves Present unless typing. */
export function classKey(k: ClassKeyCtx): 'prev' | 'next' | 'exit' | null {
  if (k.alt || k.ctrl || k.meta || k.shift || k.defaultPrevented) return null
  if (k.key === 'Escape') return k.present && !k.inField ? 'exit' : null
  if (k.key !== 'ArrowLeft' && k.key !== 'ArrowRight') return null
  if (k.inField || k.onGrip || k.dialogOpen || k.panelOpen) return null
  return k.key === 'ArrowRight' ? 'next' : 'prev'
}

/**
 * What fits on a unit's bar. A phonics unit ("Closed Syllables · Consonant Digraphs: sh") shows its pattern ("sh"),
 * since the section name is the same for weeks on end; any other unit shows its badge ("Unit 4", "M3 W1"),
 * "SL 2" for a School Link, else its name.
 */
export function unitLabel(title: string, phonics: boolean): string {
  const t = splitUnitTitle(title)
  if (phonics) {
    // The pattern follows the first colon outside brackets; an aside in brackets ("(& new grapheme: ng)") is dropped.
    const name = t.name.replace(/\s*\(&[^)]*\)/g, '')
    let p = name.includes(':') ? name.slice(name.indexOf(':') + 1) : name
    p = p.replace(/^\s*Suffix\s+/i, '').replace(/<([^>]+)>\s*spells\s*/i, '$1 → ').replace(/[<>]/g, '').replace(/\bTogether\b/i, '').replace(/,\s*/g, ' ')
    return p.replace(/\s+/g, ' ').trim() || t.name
  }
  const sl = t.name.match(/^School Link\s*(\d+)/i)
  // A novel's chapters ("Week 1 · Ch 1 Pack") are named by chapter, not by week.
  if (/^Week\s*\d+$/i.test(t.badge)) return t.name
  if (/^Ch\s*\d+$/i.test(t.badge)) return `${t.badge} ${t.name}`
  return t.badge || (sl ? `SL ${sl[1]}` : t.name)
}

/** The units from one to the other, both included, in the list's order; either end may come first, and an end that is not in the list means the start or the end. */
export function unitsInRange<T extends { id: string }>(list: T[], fromId: string, toId: string): T[] {
  let a = list.findIndex(u => u.id === fromId), b = list.findIndex(u => u.id === toId)
  if (a < 0) a = 0
  if (b < 0) b = list.length - 1
  if (a > b) [a, b] = [b, a]
  return list.slice(a, b + 1)
}

// ─── Labels that fit a bar ────────────────────────────────────────

/** Short forms of Science of Reading patterns too long for a thin bar (the full pattern stays in the bar's tooltip). */
const PHONICS_SHORT: Record<string, string> = {
  "All Short Vowels": "All short",
  "Beginning /k/ spelling rule": "/k/ c k",
  "Digraph & Triple Blends (str spr spl scr)": "str spr spl scr",
  "One-syllable Open": "Open",
  "Y as a vowel (long i)": "y = long i",
  "Drop the y make it an i": "y → i",
  "ge and dge spelling rule": "ge dge",
  "Silent e with suffixes": "e + suffix",
  "ie; other sounds of ea": "ie ea",
  "Short /oo/ (as in book)": "oo (book)",
  "/ou/ = ou and ow": "ou ow",
  "VCCV Words (closed-closed)": "VC/CV",
  "Y spells /ē/ & review Suffix -y": "y = /ē/",
  "VCCCV Syllable Division Rule (closed-closed)": "VC/CCV",
  "VCV Words (V-CV and VC-V)": "V/CV VC/V",
  "Soft c and Soft G": "soft c g",
  "2-Syllable Words with silent e": "2-syl e",
  "2-Syllable Words with Bossy r": "2-syl r",
  "2-Syllable Words with long Vowel Teams": "2-syl teams",
  "2-Syllable Words with Vowel Teams (ou ow oo ue ew oi oy aw)": "2-syl ou oi aw",
  "-al/-ial (final stable cial tial)": "-al -ial",
  "ild old ost ind olt": "ild old ost",
  "Suffixes -er and -est": "-er -est",
  "Prefixes re- un-": "re- un-",
  "Prefixes pre- and mis-": "pre- mis-",
  "Prefixes con com in im": "con com in im",
  "Prefixes de dis": "de- dis-",
  "Prefix sub- trans-": "sub- trans-",
  "Prefix ex-": "ex-",
  "ir er ur = /er/": "ir er ur",
  "oy and oi": "oy oi",
  "aw and au": "aw au",
  "-ive and -ion": "-ive -ion",
  "Compound Words": "Compounds",
  "Consonant -le": "-le",
  "The Schwa": "schwa",
  "-ng and -nk": "-ng -nk",
  "Beginning Blends": "Blends",
  "Ending Blends": "End blends",
  "Review all": "Review",
  "-ful -less -ly -ness": "-ful -less",
}
/** A pattern with no set short form loses its filler words and brackets: "Prefixes up- and down-" → "up- down-". */
const shortenPattern = (p: string) => p.replace(/\([^)]*\)/g, ' ').replace(/\b(Prefix(es)?|Suffix(es)?|Words?|with|and|spelling|rule)\b/gi, ' ').replace(/\s+/g, ' ').trim()

/** What a unit's bar can say, longest first: a phonics pattern then its short form; "Unit 4", "U4", "4"; "School Link 2", "SL 2", "SL". */
export function unitLabels(title: string, phonics: boolean): string[] {
  const full = unitLabel(title, phonics)
  if (phonics) {
    const s = PHONICS_SHORT[full] ?? shortenPattern(full)
    return s && s !== full ? [full, s] : [full]
  }
  const u = full.match(/^Unit\s*(\d+)$/i)
  if (u) return [`Unit ${u[1]}`, `U${u[1]}`, u[1]]
  const sl = full.match(/^SL\s*(\d+)$/i)
  if (sl) return [`School Link ${sl[1]}`, `SL ${sl[1]}`, 'SL']
  const ch = full.match(/^Ch\s*(\d+)\b./i)
  if (ch) return [full, `Ch ${ch[1]}`, ch[1]]
  return [full]
}

/** The longest label that fits `room` pixels, or the shortest when none does. */
export function pickLabel(labels: string[], room: number, width: (t: string) => number): string {
  return labels.find(t => width(t) <= room) ?? labels[labels.length - 1] ?? ''
}

/** For bars of one kind in a row (every "Unit n"): the index of the longest form that fits every bar, so the row reads Unit 1 … Unit 12, never Unit 9 next to U10. */
export function levelForAll(labelSets: string[][], rooms: number[], width: (t: string) => number): number {
  let level = 0
  labelSets.forEach((ls, i) => { const k = ls.findIndex(t => width(t) <= rooms[i]); level = Math.max(level, k < 0 ? ls.length - 1 : k) })
  return level
}

/** The term end is a hard stop: of the moves from `d` back towards none, the first whose lengths grow the book by no more than `room` weeks (`make(0)` when none does). A shorter book always fits. */
export function withinRoom(make: (d: number) => number[], d: number, base: number[], room: number): number[] {
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)
  const b = sum(base), cap = Math.max(0, room) + 1e-9
  for (let x = Math.round(d); x !== 0; x += x > 0 ? -1 : 1) { const n = make(x); if (sum(n) - b <= cap) return n }
  return make(0)
}
