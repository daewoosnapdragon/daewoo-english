import { describe, it, expect } from 'vitest'
import { LADDERS, resolveLadders, ladderMarks, neighbours, compareLevels, startingModules } from '../bookLadder'
import type { ResolvedLadder } from '../bookLadder'
import type { CurriculumBook, CurriculumSeries } from '../curriculumCore'
import type { CurriculumPlacement, Term } from '../curriculumPacing'

const bk = (id: string, series_id: string, level: string, status: string = 'active', title = id): CurriculumBook =>
  ({ id, series_id, level_number: level, title, status, drive_folder_url: '', notes: '', created_at: '', updated_at: '' }) as CurriculumBook
const se = (id: string, name: string): CurriculumSeries =>
  ({ id, name, publisher: '', strand: 'reading', color: '', kind: 'core', sort_order: 0, created_at: '' }) as unknown as CurriculumSeries
const pl = (id: string, book_id: string, term: Term): CurriculumPlacement =>
  ({ id, book_id, english_class: 'Daisy', grade: 3, academic_year: '2025-26', term, is_master: false, created_by: null, created_at: '', updated_at: '' })

const RICH = ['Basic 1', 'Basic 1 Plus', 'Basic 2', 'Basic 2 Plus', 'Basic 3', 'Basic 3 Plus', 'Intermediate 1', 'Intermediate 1 Plus', 'Intermediate 2', 'Intermediate 2 Plus', 'Intermediate 3', 'Intermediate 3 Plus']
const WONDER = ['Intermediate 1', 'Intermediate 2', 'Intermediate 3', 'Advanced 1', 'Advanced 2', 'Advanced 3', 'Master 1', 'Master 2', 'Master 3']

const allSeries = [
  se('easy', 'Easy Reading'), se('rich', 'Rich Reading'), se('wonder', 'Wonderskills Reading'), se('into', 'Into Reading'),
  se('novel', 'Novel study'), se('sp', 'Super Phonics'), se('sor', 'Science of Reading'), se('hih', 'Hand in Hand'),
]
const make = (series: string, prefix: string, levels: string[], status = 'active') => levels.map(l => bk(`${prefix}-${l}`, series, l, status))
const fullBooks = (): CurriculumBook[] => [
  ...make('easy', 'easy', ['1', '2', '3']), ...make('rich', 'rich', RICH), ...make('wonder', 'wonder', WONDER),
  ...make('into', 'into', ['1', '2', '3', '4']), bk('nv1', 'novel', '1', 'active', 'Wonder'),
  ...make('sp', 'sp', ['1', '2', '3', '4', '5']), ...make('sor', 'sor', ['1', '2', '3', '4', '5', '6', '7', '8', '9']),
  ...make('hih', 'hih', ['Starter', '1', '2', '3', '4', '5', '6']),
]
const ladderOf = (r: ReturnType<typeof resolveLadders>, strand: string) => r.ladders.find(l => l.strand === strand) as ResolvedLadder
const rungs = (l: ResolvedLadder, trackIdx = 0) => l.tracks[trackIdx].groups.flatMap(g => g.rungs)
const rungKey = (l: ResolvedLadder, series: string, level: string) => {
  for (const t of l.tracks) for (const g of t.groups) for (const r of g.rungs) if (r.series === series && r.level === level) return r.key
  throw new Error('no rung ' + series + ' ' + level)
}
const marksFor = (l: ResolvedLadder, last: CurriculumPlacement[]) => {
  const m = ladderMarks(l, last)
  const byName: Record<string, string> = {}
  for (const t of l.tracks) for (const g of t.groups) for (const r of g.rungs) { const v = m.get(r.key); if (v) byName[`${r.series} ${r.level}`] = v }
  return byName
}

describe('resolveLadders', () => {
  const r = resolveLadders(fullBooks(), allSeries)
  it('orders reading, phonics, speaking', () => {
    expect(r.ladders.map(l => l.strand)).toEqual(['reading', 'phonics', 'speaking'])
    expect(LADDERS.map(l => l.strand)).toEqual(['reading', 'phonics', 'speaking'])
  })
  it('reading has one track of five series', () => {
    const reading = ladderOf(r, 'reading')
    expect(reading.tracks).toHaveLength(1)
    expect(reading.tracks[0].groups.map(g => g.series)).toEqual(['Easy Reading', 'Rich Reading', 'Wonderskills Reading', 'Into Reading', 'Novel study'])
  })
  it('phonics has two tracks and Super Phonics flows into Science of Reading', () => {
    const ph = ladderOf(r, 'phonics')
    expect(ph.tracks).toHaveLength(2)
    expect(ph.tracks[0].then).toBe(ph.tracks[1].id)
    expect(ph.tracks[1].then).toBeUndefined()
  })
  it('lists Hand in Hand and Wonderskills levels in order', () => {
    expect(rungs(ladderOf(r, 'speaking')).map(x => x.level)).toEqual(['Starter', '1', '2', '3', '4', '5', '6'])
    const w = ladderOf(r, 'reading').tracks[0].groups.find(g => g.series === 'Wonderskills Reading')!
    expect(w.rungs.map(x => x.level)).toEqual(WONDER)
  })
  it('keys rungs as trackId:index', () => {
    const l = ladderOf(r, 'speaking')
    expect(rungs(l).map(x => x.key)).toEqual([0, 1, 2, 3, 4, 5, 6].map(i => `${l.tracks[0].id}:${i}`))
  })
  it('gives a missing book a null rung that cannot be picked', () => {
    const books = fullBooks().filter(b => b.id !== 'rich-Basic 2')
    const rung = rungs(ladderOf(resolveLadders(books, allSeries), 'reading')).find(x => x.series === 'Rich Reading' && x.level === 'Basic 2')!
    expect(rung.book).toBeNull()
    expect(rung.pickable).toBe(false)
  })
  it('keeps a retired ladder book on the ladder, unpickable, out of others', () => {
    const books = fullBooks().map(b => (b.id === 'rich-Basic 3' ? { ...b, status: 'retired' } : b)) as CurriculumBook[]
    const res = resolveLadders(books, allSeries)
    const rung = rungs(ladderOf(res, 'reading')).find(x => x.level === 'Basic 3')!
    expect(rung.book?.id).toBe('rich-Basic 3')
    expect(rung.pickable).toBe(false)
    expect(res.others.map(b => b.id)).not.toContain('rich-Basic 3')
  })
  it('sends unmatched books to others, but not retired ones', () => {
    const books = [...fullBooks(), bk('g', 'gf', 'A'), bk('rb9', 'rich', 'Basic 9'), bk('gone', 'gf', 'B', 'retired')]
    const res = resolveLadders(books, [...allSeries, se('gf', 'Grammar Fun')])
    expect(res.others.map(b => b.id).sort()).toEqual(['g', 'rb9'])
  })
  it('ignores case and spaces when matching', () => {
    const res = resolveLadders([bk('x', 's', 'basic 1 plus')], [se('s', ' rich reading ')])
    const rung = rungs(ladderOf(res, 'reading')).find(x => x.level === 'Basic 1 Plus')!
    expect(rung.book?.id).toBe('x')
    expect(res.others).toEqual([])
  })
  it('lists Novel study books by title', () => {
    const res = resolveLadders([bk('a', 'novel', '1', 'active', 'Wonder'), bk('b', 'novel', '2', 'active', 'A Wolf Called Wander')], allSeries)
    const g = ladderOf(res, 'reading').tracks[0].groups.find(x => x.series === 'Novel study')!
    expect(g.rungs.map(x => x.book?.id)).toEqual(['b', 'a'])
  })
  it('has no Novel study rungs when the series has no books', () => {
    const res = resolveLadders([], allSeries)
    const g = ladderOf(res, 'reading').tracks[0].groups.find(x => x.series === 'Novel study')!
    expect(g.rungs).toEqual([])
  })
})

describe('ladderMarks', () => {
  const reading = () => ladderOf(resolveLadders(fullBooks(), allSeries), 'reading')
  it('marks last, next, jump and lower', () => {
    const m = marksFor(reading(), [pl('p', 'rich-Basic 3', 'fall')])
    expect(m['Rich Reading Basic 3']).toBe('last')
    expect(m['Rich Reading Basic 3 Plus']).toBe('next')
    expect(m['Rich Reading Intermediate 1']).toBe('jump')
    for (const k of ['Easy Reading 1', 'Easy Reading 2', 'Easy Reading 3', 'Rich Reading Basic 1', 'Rich Reading Basic 1 Plus', 'Rich Reading Basic 2', 'Rich Reading Basic 2 Plus'])
      expect(m[k]).toBe('lower')
    expect(m['Rich Reading Intermediate 1 Plus']).toBeUndefined()
  })
  it('counts from the latest term', () => {
    const m = marksFor(reading(), [pl('a', 'rich-Basic 2 Plus', 'spring'), pl('b', 'rich-Basic 3', 'fall')])
    expect(m['Rich Reading Basic 3']).toBe('last')
    expect(m['Rich Reading Basic 2 Plus']).toBe('lower')
    expect(m['Rich Reading Basic 3 Plus']).toBe('next')
  })
  it('prefers year over spring', () => {
    const m = marksFor(reading(), [pl('a', 'rich-Basic 3', 'spring'), pl('b', 'rich-Basic 1', 'year')])
    expect(m['Rich Reading Basic 1']).toBe('last')
  })
  it('steps across series', () => {
    const m = marksFor(reading(), [pl('a', 'rich-Intermediate 3 Plus', 'fall')])
    expect(m['Wonderskills Reading Intermediate 1']).toBe('next')
    expect(m['Wonderskills Reading Intermediate 2']).toBe('jump')
  })
  it('follows the track link in phonics', () => {
    const ph = ladderOf(resolveLadders(fullBooks(), allSeries), 'phonics')
    let m = marksFor(ph, [pl('a', 'sp-5', 'fall')])
    expect(m['Science of Reading 1']).toBe('next')
    expect(m['Science of Reading 2']).toBe('jump')
    m = marksFor(ph, [pl('a', 'sp-4', 'fall')])
    expect(m['Super Phonics 5']).toBe('next')
    expect(m['Science of Reading 1']).toBe('jump')
  })
  it('counts missing rungs as steps', () => {
    const books = fullBooks().filter(b => b.id !== 'rich-Basic 2')
    const l = ladderOf(resolveLadders(books, allSeries), 'reading')
    const m = ladderMarks(l, [pl('a', 'rich-Basic 1 Plus', 'fall')])
    expect(m.get(rungKey(l, 'Rich Reading', 'Basic 2'))).toBe('next')
    expect(m.get(rungKey(l, 'Rich Reading', 'Basic 2 Plus'))).toBe('jump')
  })
  it('steps over retired rungs', () => {
    const books = fullBooks().map(b => (b.id === 'rich-Basic 3' ? { ...b, status: 'retired' } : b)) as CurriculumBook[]
    const l = ladderOf(resolveLadders(books, allSeries), 'reading')
    const m = marksFor(l, [pl('a', 'rich-Basic 2 Plus', 'fall')])
    expect(m['Rich Reading Basic 3 Plus']).toBe('next')
    expect(m['Rich Reading Basic 3']).toBeUndefined()
  })
  it('still marks a retired book from last year as last', () => {
    const books = fullBooks().map(b => (b.id === 'rich-Basic 3' ? { ...b, status: 'retired' } : b)) as CurriculumBook[]
    const l = ladderOf(resolveLadders(books, allSeries), 'reading')
    const m = marksFor(l, [pl('a', 'rich-Basic 3', 'fall')])
    expect(m['Rich Reading Basic 3']).toBe('last')
    expect(m['Rich Reading Basic 3 Plus']).toBe('next')
  })
  it('jumps over a retired rung', () => {
    const books = fullBooks().map(b => (b.id === 'rich-Basic 3' ? { ...b, status: 'retired' } : b)) as CurriculumBook[]
    const l = ladderOf(resolveLadders(books, allSeries), 'reading')
    const m = marksFor(l, [pl('a', 'rich-Basic 2 Plus', 'fall')])
    expect(m['Rich Reading Basic 3 Plus']).toBe('next')
    expect(m['Rich Reading Intermediate 1']).toBe('jump')
    expect(m['Rich Reading Basic 3']).toBeUndefined()
  })
  it('finds the rung for a retired twin of the in-use book', () => {
    const books = [...fullBooks(), bk('rich-old', 'rich', 'Basic 2', 'retired')]
    const l = ladderOf(resolveLadders(books, allSeries), 'reading')
    const m = marksFor(l, [pl('a', 'rich-old', 'fall')])
    expect(m['Rich Reading Basic 2']).toBe('last')
    expect(m['Rich Reading Basic 2 Plus']).toBe('next')
    expect(m['Rich Reading Basic 3']).toBe('jump')
  })
  it('with onlyLast (a new first-grade class) marks just last year\'s book', () => {
    const l = reading()
    const m = ladderMarks(l, [pl('a', 'rich-Basic 3', 'fall')], { onlyLast: true })
    expect(Array.from(m.values())).toEqual(['last'])
    expect(m.get(rungKey(l, 'Rich Reading', 'Basic 3'))).toBe('last')
  })
  it('has no next at the end of a ladder', () => {
    const l = ladderOf(resolveLadders(fullBooks(), allSeries), 'speaking')
    const m = marksFor(l, [pl('a', 'hih-6', 'fall')])
    expect(new Set(Object.values(m))).toEqual(new Set(['last', 'lower']))
    expect(m['Hand in Hand 6']).toBe('last')
  })
  it('handles the only Novel study book', () => {
    const res = resolveLadders([bk('a', 'novel', '1', 'active', 'Wonder')], allSeries)
    const m = marksFor(ladderOf(res, 'reading'), [pl('p', 'a', 'fall')])
    expect(m['Novel study 1']).toBe('last')
    expect(Object.values(m)).not.toContain('next')
    expect(Object.values(m)).not.toContain('jump')
  })
  it('marks nothing on a track with no last-year book', () => {
    const ph = ladderOf(resolveLadders(fullBooks(), allSeries), 'phonics')
    expect(ladderMarks(ph, [pl('a', 'rich-Basic 3', 'fall')]).size).toBe(0)
    const m = marksFor(ph, [pl('a', 'sor-3', 'fall')])
    expect(Object.keys(m).some(k => k.startsWith('Super Phonics'))).toBe(false)
    expect(m['Science of Reading 4']).toBe('next')
  })
})

describe('neighbours', () => {
  it('gives the classes either side', () => {
    expect(neighbours('Lily')).toEqual({ below: null, above: 'Camellia' })
    expect(neighbours('Snapdragon')).toEqual({ below: 'Marigold', above: null })
    expect(neighbours('Daisy')).toEqual({ below: 'Camellia', above: 'Sunflower' })
  })
  it('gives nothing for an unplaced class', () => {
    expect(neighbours('Nobody')).toEqual({ below: null, above: null })
  })
})

describe('compareLevels', () => {
  it('follows the ladder', () => {
    expect(compareLevels('Hand in Hand', 'Starter', '1')).toBeLessThan(0)
    expect(compareLevels('Wonderskills Reading', 'Advanced 1', 'Intermediate 3')).toBeGreaterThan(0)
    expect(compareLevels(' rich reading ', 'basic 2', 'Basic 1 Plus')).toBeGreaterThan(0)
  })
  it('puts unlisted levels after listed ones, numerically', () => {
    expect(compareLevels('Hand in Hand', 'Extra', '6')).toBeGreaterThan(0)
    expect(compareLevels('Hand in Hand', '6', 'Extra')).toBeLessThan(0)
    expect(compareLevels('Grammar Fun', 'Unit 2', 'Unit 10')).toBeLessThan(0)
  })
})

describe('Easy Reading Plus books', () => {
  it('sit after each Easy Reading level, and "1+" matches "1 Plus"', () => {
    const books = [...fullBooks(), bk('er1p', 'easy', '1+'), bk('er2p', 'easy', '2 Plus'), bk('er3p', 'easy', '3 plus')]
    const r = resolveLadders(books, allSeries)
    const easy = ladderOf(r, 'reading').tracks[0].groups[0].rungs
    expect(easy.map(x => x.level)).toEqual(['1', '1 Plus', '2', '2 Plus', '3', '3 Plus'])
    expect(easy.map(x => x.book?.id)).toEqual(['easy-1', 'er1p', 'easy-2', 'er2p', 'easy-3', 'er3p'])
    expect(r.others.map(b => b.id)).not.toContain('er1p')
    expect(marksFor(ladderOf(r, 'reading'), [pl('a', 'easy-3', 'fall')])).toMatchObject({ 'Easy Reading 3 Plus': 'next', 'Rich Reading Basic 1': 'jump' })
  })
})

describe('startingModules', () => {
  it("uses last year's modules when known", () => {
    expect(startingModules(['M1', 'M2'], ['M1', 'M2', 'M3', 'M4'])).toEqual(['M1', 'M2'])
  })
  it('falls back to every module when last year is unknown or no longer matches', () => {
    expect(startingModules([], ['M1', 'M2'])).toEqual(['M1', 'M2'])
    expect(startingModules(['M9'], ['M1', 'M2'])).toEqual(['M1', 'M2'])
  })
})

describe('ladderRank', () => {
  it('orders a series by its ladder, other series by the ladder order, own books last', async () => {
    const { ladderRank } = await import('@/lib/bookLadder')
    const sor = ['6', '4', '2', '7', '3', '5'].sort((a, b) => ladderRank('Science of Reading', a) - ladderRank('Science of Reading', b))
    expect(sor).toEqual(['2', '3', '4', '5', '6', '7'])
    expect(ladderRank('Super Phonics', '5')).toBeLessThan(ladderRank('Science of Reading', '1'))
    expect(ladderRank('Easy Reading', '3 Plus')).toBeLessThan(ladderRank('Rich Reading', 'Basic 1'))
    expect(ladderRank('Other', '')).toBeGreaterThan(ladderRank('Novel study', ''))
  })
})
