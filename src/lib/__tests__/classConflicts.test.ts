import { describe, it, expect } from 'vitest'
import { findConflicts, conflictText, classFlags, flagLines } from '../classConflicts'
import type { Conflict } from '../classConflicts'
import type { CurriculumBook, CurriculumSeries } from '../curriculumCore'
import type { CurriculumPlacement, Term } from '../curriculumPacing'

const bk = (id: string, series_id: string, level: string, status: string = 'active'): CurriculumBook =>
  ({ id, series_id, level_number: level, title: id === 'novWonder' ? 'Wonder' : id === 'novWolf' ? 'A Wolf Called Wander' : id, status, drive_folder_url: '', notes: '', created_at: '', updated_at: '' }) as CurriculumBook
const se = (id: string, name: string, kind = 'core', strand = 'reading'): CurriculumSeries =>
  ({ id, name, publisher: '', strand, color: '', kind, sort_order: 0, created_at: '' }) as unknown as CurriculumSeries
let n = 0
const pl = (cls: string, grade: number, book_id: string, term: Term = 'spring', o: Partial<CurriculumPlacement> = {}): CurriculumPlacement =>
  ({ id: `p${++n}`, book_id, english_class: cls, grade, academic_year: '2026-27', term, is_master: true, created_by: null, created_at: '', updated_at: '', ...o })

const series = [se('rich', 'Rich Reading'), se('easy', 'Easy Reading'), se('into', 'Into Reading', 'anthology'), se('sp', 'Super Phonics'), se('sor', 'Science of Reading'), se('hih', 'Hand in Hand'), se('misc', 'Misc'), se('nov', 'Novel study'), se('gram', 'Grammar Time', 'core', 'grammar')]
const books = [
  bk('rb1', 'rich', 'Basic 1'), bk('rb2', 'rich', 'Basic 2'), bk('rb3', 'rich', 'Basic 3'), bk('rb3r', 'rich', 'Basic 3 Plus', 'retired'), bk('rb3old', 'rich', 'Basic 3', 'retired'),
  bk('into1', 'into', '1'), bk('sp3', 'sp', '3'), bk('sp5', 'sp', '5'), bk('sor1', 'sor', '1'), bk('sor4', 'sor', '4'),
  bk('hih2', 'hih', '2'), bk('loose', 'misc', 'X'), bk('novWonder', 'nov', 'Wonder'), bk('novWolf', 'nov', 'A Wolf Called Wander'), bk('gram1', 'gram', '1'), bk('nos', 'ghost', '1'),
]
const mods: Record<string, string[]> = {}
const run = (placements: CurriculumPlacement[]) => findConflicts({ placements, year: '2026-27', prevYear: '2025-26', books, series, modulesOf: p => mods[p.id] ?? [] })
const kinds = (m: Map<string, Conflict[]>, id: string) => (m.get(id) ?? []).map(c => c.kind)

describe('same book', () => {
  it('flags both sides when spring meets spring', () => {
    const a = pl('Camellia', 3, 'rb2'), b = pl('Daisy', 3, 'rb2')
    const m = run([a, b])
    expect(m.get(a.id)).toContainEqual({ kind: 'same-book', otherClass: 'Daisy', otherBookId: 'rb2' })
    expect(m.get(b.id)).toContainEqual({ kind: 'same-book', otherClass: 'Camellia', otherBookId: 'rb2' })
  })
  it('needs overlapping terms; year overlaps both', () => {
    const a = pl('Camellia', 3, 'rb2', 'spring'), b = pl('Daisy', 3, 'rb2', 'fall')
    expect(run([a, b]).size).toBe(0)
    const c = pl('Daisy', 3, 'rb2', 'year')
    expect(kinds(run([a, c]), a.id)).toContain('same-book')
    const f = pl('Camellia', 3, 'rb2', 'fall')
    expect(kinds(run([f, c]), f.id)).toContain('same-book')
  })
  it('lets Hand in Hand, Super Phonics and Science of Reading be shared', () => {
    for (const id of ['hih2', 'sp3', 'sor4']) {
      const m = run([pl('Camellia', 3, id), pl('Daisy', 3, id)])
      expect(Array.from(m.values()).flat().some(c => c.kind === 'same-book')).toBe(false)
    }
  })
  it('ignores other grades, other years, non-master and non-neighbours', () => {
    const a = pl('Camellia', 3, 'rb2')
    expect(run([a, pl('Daisy', 4, 'rb2')]).size).toBe(0)
    expect(run([a, pl('Daisy', 3, 'rb2', 'spring', { academic_year: '2025-26' })]).size).toBe(0)
    expect(run([a, pl('Daisy', 3, 'rb2', 'spring', { is_master: false })]).size).toBe(0)
    expect(run([a, pl('Sunflower', 3, 'rb2')]).size).toBe(0)
  })
})

describe('same book is for reading books only', () => {
  it('does not flag a Grammar book in neighbouring classes', () => {
    const m = run([pl('Camellia', 3, 'gram1'), pl('Daisy', 3, 'gram1')])
    expect(Array.from(m.values()).flat().some(c => c.kind === 'same-book')).toBe(false)
  })
  it('still flags a reading novel in both', () => {
    const a = pl('Camellia', 3, 'novWonder'), b = pl('Daisy', 3, 'novWonder')
    expect(kinds(run([a, b]), a.id)).toContain('same-book')
  })
})

describe('novels tie with each other', () => {
  it('two different novels in neighbouring classes: no harder/easier', () => {
    expect(run([pl('Camellia', 3, 'novWonder'), pl('Daisy', 3, 'novWolf')]).size).toBe(0)
    expect(run([pl('Camellia', 3, 'novWolf'), pl('Daisy', 3, 'novWonder')]).size).toBe(0)
  })
  it('last year novel A, this year novel B: not backwards', () => {
    const last = pl('Camellia', 2, 'novWonder', 'spring', { academic_year: '2025-26' })
    expect(run([last, pl('Camellia', 3, 'novWolf')]).size).toBe(0)
  })
  it('a novel still outranks Into Reading 4 in the class above', () => {
    const into4 = bk('into4', 'into', '4')
    books.push(into4)
    try {
      const a = pl('Camellia', 3, 'novWolf'), b = pl('Daisy', 3, 'into4')
      expect(kinds(run([a, b]), a.id)).toEqual(['harder-than-above'])
    } finally { books.pop() }
  })
})

describe('Into Reading modules', () => {
  const two = (x: string[], y: string[]) => {
    const a = pl('Camellia', 3, 'into1'), b = pl('Daisy', 3, 'into1')
    mods[a.id] = x; mods[b.id] = y
    return { a, b, m: run([a, b]) }
  }
  it('is fine on different modules', () => {
    expect(two(['M1', 'M2', 'M3', 'M4', 'M5'], ['M6', 'M7', 'M8', 'M9', 'M10']).m.size).toBe(0)
  })
  it('flags overlapping modules', () => {
    const { a, b, m } = two(['M1', 'M2', 'M3', 'M4', 'M5'], ['M4', 'M5', 'M6', 'M7', 'M8'])
    expect(m.get(a.id)).toEqual([{ kind: 'same-modules', otherClass: 'Daisy', otherBookId: 'into1', modules: ['M4', 'M5'] }])
    expect(m.get(b.id)).toEqual([{ kind: 'same-modules', otherClass: 'Camellia', otherBookId: 'into1', modules: ['M4', 'M5'] }])
  })
  it('does not flag when a side has no modules', () => {
    expect(two(['M1'], []).m.size).toBe(0)
  })
})

describe('harder / easier than the neighbour', () => {
  it('flags both sides', () => {
    const a = pl('Camellia', 3, 'rb3'), b = pl('Daisy', 3, 'rb2')
    const m = run([a, b])
    expect(m.get(a.id)).toEqual([{ kind: 'harder-than-above', otherClass: 'Daisy', otherBookId: 'rb2' }])
    expect(m.get(b.id)).toEqual([{ kind: 'easier-than-below', otherClass: 'Camellia', otherBookId: 'rb3' }])
  })
  it('is quiet at equal rungs in different terms', () => {
    expect(run([pl('Camellia', 3, 'rb2', 'spring'), pl('Daisy', 3, 'rb2', 'fall')]).size).toBe(0)
  })
  it('compares the hardest book per track only', () => {
    const lo = pl('Camellia', 3, 'rb1', 'spring'), hi = pl('Camellia', 3, 'rb3', 'fall'), d = pl('Daisy', 3, 'rb2', 'spring')
    const m = run([lo, hi, d])
    expect(kinds(m, hi.id)).toEqual(['harder-than-above'])
    expect(m.has(lo.id)).toBe(false)
    expect(m.get(d.id)).toEqual([{ kind: 'easier-than-below', otherClass: 'Camellia', otherBookId: 'rb3' }])
  })
  it('ties go to the later term', () => {
    const s = pl('Camellia', 3, 'rb3', 'spring'), f = pl('Camellia', 3, 'rb3', 'fall'), d = pl('Daisy', 3, 'rb2', 'year')
    const m = run([s, f, d])
    expect(m.has(s.id)).toBe(false)
    expect(kinds(m, f.id)).toEqual(['harder-than-above'])
  })
  it('does not compare across tracks', () => {
    expect(run([pl('Camellia', 3, 'sp5'), pl('Daisy', 3, 'sor1')]).size).toBe(0)
  })
  it('handles the ends of the ladder', () => {
    expect(run([pl('Lily', 3, 'rb3')]).size).toBe(0)
    expect(run([pl('Snapdragon', 3, 'rb3')]).size).toBe(0)
    const m = run([pl('Lily', 3, 'rb3'), pl('Camellia', 3, 'rb2')])
    expect(m.size).toBe(2)
  })
  it('compares a retired book by its rung', () => {
    const a = pl('Camellia', 3, 'rb3r'), b = pl('Daisy', 3, 'rb1')
    expect(kinds(run([a, b]), a.id)).toEqual(['harder-than-above'])
  })
  it('ignores books with no series and books off the ladder', () => {
    for (const id of ['nos', 'loose']) {
      expect(run([pl('Camellia', 3, id), pl('Daisy', 3, 'rb1')]).size).toBe(0)
      expect(run([pl('Camellia', 3, 'rb1'), pl('Daisy', 3, id)]).size).toBe(0)
    }
  })
})

describe('backwards from last year', () => {
  const last = (grade: number, id: string) => pl('Camellia', grade, id, 'spring', { academic_year: '2025-26' })
  it('flags an easier book than last year\'s grade below', () => {
    const now = pl('Camellia', 3, 'rb2')
    const m = run([last(2, 'rb3'), now])
    expect(m.get(now.id)).toEqual([{ kind: 'backwards', otherClass: null, otherBookId: 'rb3' }])
  })
  it('flags from a last-year placement on a retired twin of the rung', () => {
    const now = pl('Camellia', 3, 'rb2')
    expect(kinds(run([last(2, 'rb3old'), now]), now.id)).toEqual(['backwards'])
  })
  it('is quiet when equal or harder, and for G1', () => {
    expect(run([last(2, 'rb2'), pl('Camellia', 3, 'rb2')]).size).toBe(0)
    expect(run([last(1, 'rb3'), pl('Camellia', 1, 'rb1')]).size).toBe(0)
  })
  it('is quiet with no last year or an unladdered book', () => {
    expect(run([pl('Camellia', 3, 'rb1')]).size).toBe(0)
    expect(run([last(2, 'loose'), pl('Camellia', 3, 'rb1')]).size).toBe(0)
  })
})

describe('conflictText', () => {
  const name = (id: string) => ({ rb2: 'Rich Reading Basic 2', rb3: 'Rich Reading Basic 3' }[id] ?? id)
  const t = (c: Conflict, ko = false) => conflictText(c, 3, name, ko)
  const cs: Conflict[] = [
    { kind: 'same-book', otherClass: 'Daisy', otherBookId: 'rb2' },
    { kind: 'same-modules', otherClass: 'Daisy', otherBookId: 'into1', modules: ['M4', 'M5'] },
    { kind: 'harder-than-above', otherClass: 'Daisy', otherBookId: 'rb2' },
    { kind: 'easier-than-below', otherClass: 'Camellia', otherBookId: 'rb3' },
    { kind: 'backwards', otherClass: null, otherBookId: 'rb3' },
  ]
  it('reads in English', () => {
    expect(cs.map(c => t(c))).toEqual([
      'Same book as Daisy G3', 'Same modules as Daisy G3: M4–M5',
      'Harder than Daisy G3: Rich Reading Basic 2', 'Easier than Camellia G3: Rich Reading Basic 3',
      'Easier than last year: Rich Reading Basic 3',
    ])
  })
  it('has Korean', () => {
    for (const c of cs) { expect(t(c, true)).toBeTruthy(); expect(t(c, true)).not.toBe(t(c)) }
  })
})

describe('classFlags', () => {
  const name = (id: string) => ({ rb2: 'Rich Reading Basic 2', rb3: 'Rich Reading Basic 3', easy2: 'Easy Reading 2' } as Record<string, string>)[id] ?? id
  it('lists the flags of a class in words, by grade, naming its own book and the reason', () => {
    const a4 = pl('Camellia', 4, 'easy2'), a3 = pl('Camellia', 3, 'rb3'), d3 = pl('Daisy', 3, 'rb2'), other = pl('Camellia', 3, 'rb2', 'spring', { academic_year: '2025-26' })
    const flags = new Map<string, Conflict[]>([
      [a4.id, [{ kind: 'same-book', otherClass: 'Lily', otherBookId: 'easy2' }]],
      [a3.id, [{ kind: 'harder-than-above', otherClass: 'Daisy', otherBookId: 'rb2' }]],
      [d3.id, [{ kind: 'easier-than-below', otherClass: 'Camellia', otherBookId: 'rb3' }]],
      [other.id, [{ kind: 'backwards', otherClass: null, otherBookId: 'rb3' }]],
    ])
    const list = classFlags('Camellia', '2026-27', [a4, a3, d3, other], flags, name, false)
    expect(list.map(f => f.text)).toEqual([
      'G3 Rich Reading Basic 3 — Harder than Daisy G3: Rich Reading Basic 2',
      'G4 Easy Reading 2 — Same book as Lily G4',
    ])
    expect(list[0]).toMatchObject({ grade: 3, placementId: a3.id, book: 'Rich Reading Basic 3', reason: 'Harder than Daisy G3: Rich Reading Basic 2' })
    expect(classFlags('Camellia', '2026-27', [a3], flags, name, true)[0].text).toBe('3학년 Rich Reading Basic 3 — Daisy G3보다 어려움: Rich Reading Basic 2')
  })
  it('is empty for a class with no flags', () => {
    expect(classFlags('Lily', '2026-27', [pl('Lily', 3, 'rb2')], new Map(), name, false)).toEqual([])
  })
})

describe('flagLines', () => {
  const f = (text: string) => ({ grade: 1, placementId: text, book: '', reason: '', text })
  it('caps the list and says how many more', () => {
    expect(flagLines([f('a'), f('b')], false)).toEqual(['• a', '• b'])
    expect(flagLines([f('a'), f('b'), f('c'), f('d'), f('e')], false)).toEqual(['• a', '• b', '• c', '• +2 more'])
    expect(flagLines([f('a'), f('b')], true, 1)).toEqual(['• a', '• 외 1건'])
  })
})
