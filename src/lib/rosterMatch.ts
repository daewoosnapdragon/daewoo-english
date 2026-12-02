// Matching rows of a school roster file to students already in the app.
//
// A roster file has no student IDs, only the Korean name and the homeroom seat
// (grade, 반, 번호). Names repeat across grades (two 박서준, one in grade 1 and
// one in grade 2), so a name alone must never decide which record a row
// belongs to: picking the wrong one moves one child's grades, reading,
// attendance and notes onto the other.
//
// 1. Same name in the same seat is the same child.
// 2. Otherwise a row is matched by name within a grade either side (students
//    move up a grade at the new year), but only when that row has exactly one
//    such record and no other row of the file could claim it.
// 3. Anything else is left for a person to pick.

export interface RosterFileRow {
  korean_name: string
  grade: number
  korean_class: string
  class_number: number
  english_name?: string
}

export interface RosterDbStudent {
  id: string
  korean_name: string
  grade: number
  korean_class: string
  class_number: number
  is_active: boolean
}

export type RosterRowStatus = 'match' | 'changed' | 'new' | 'ambiguous'

export interface RosterMatchRow<S extends RosterDbStudent> {
  status: RosterRowStatus
  parsed: RosterFileRow
  existing?: S
  candidates?: S[]
  changes: string[]
  include: boolean
}

export function rosterChanges(existing: RosterDbStudent, row: RosterFileRow): string[] {
  const changes: string[] = []
  if (existing.grade !== row.grade) changes.push(`Grade ${existing.grade}→${row.grade}`)
  if (existing.korean_class !== row.korean_class) changes.push(`반 ${existing.korean_class}→${row.korean_class}`)
  if (existing.class_number !== row.class_number) changes.push(`# ${existing.class_number}→${row.class_number}`)
  return changes
}

const sameSeat = (s: RosterDbStudent, r: RosterFileRow) =>
  s.korean_name === r.korean_name && s.grade === r.grade && s.korean_class === r.korean_class && s.class_number === r.class_number

export function matchRoster<S extends RosterDbStudent>(parsed: RosterFileRow[], existing: S[]): { rows: RosterMatchRow<S>[]; missing: S[] } {
  const active = existing.filter(s => s.is_active)
  const matched = new Set<string>()
  const rows: (RosterMatchRow<S> | null)[] = parsed.map(() => null)

  const settle = (i: number, s: S) => {
    matched.add(s.id)
    const changes = rosterChanges(s, parsed[i])
    rows[i] = { status: changes.length ? 'changed' : 'match', parsed: parsed[i], existing: s, changes, include: true }
  }

  // 1. Same name, same seat.
  parsed.forEach((row, i) => {
    const seat = active.filter(s => !matched.has(s.id) && sameSeat(s, row))
    if (seat.length === 1) settle(i, seat[0])
  })

  // 2. Same name within a grade either side, only when nothing else could claim it.
  const open = parsed.map((_, i) => i).filter(i => !rows[i])
  const candidatesOf = (i: number) => active
    .filter(s => !matched.has(s.id) && s.korean_name === parsed[i].korean_name && Math.abs(s.grade - parsed[i].grade) <= 1)
    .sort((a, b) => Math.abs(a.grade - parsed[i].grade) - Math.abs(b.grade - parsed[i].grade) || a.grade - b.grade)
  const cands = new Map(open.map(i => [i, candidatesOf(i)]))
  const claims = new Map<string, number>()
  cands.forEach(cs => cs.forEach(s => claims.set(s.id, (claims.get(s.id) || 0) + 1)))

  for (const i of open) {
    const cs = cands.get(i)!
    if (cs.length === 0) rows[i] = { status: 'new', parsed: parsed[i], changes: [], include: true }
    else if (cs.length === 1 && claims.get(cs[0].id) === 1) settle(i, cs[0])
    else rows[i] = { status: 'ambiguous', parsed: parsed[i], candidates: cs, changes: [], include: true }
  }

  // In the app but not in the files, for the grades uploaded (and the grade below, who move up).
  const uploadGrades = new Set(parsed.map(p => p.grade))
  const missing = active.filter(s => !matched.has(s.id) && (uploadGrades.has(s.grade) || uploadGrades.has(s.grade + 1)))

  return { rows: rows as RosterMatchRow<S>[], missing }
}
