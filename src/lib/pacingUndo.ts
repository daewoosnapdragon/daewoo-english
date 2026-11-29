// ─── Class plans: Undo after a change to a class's plan rows ─────────────
// Before a change (a drag, units taken off, the sidebar's Save) the page keeps
// the books' plan rows as they were, and the change records exactly which rows
// it wrote: the rows it set new weeks, review or order on, the rows it took off
// and the rows it added. Undo touches only those: changed rows get their old
// weeks, review and order, rows taken off go back in (same id, order, weeks and
// review), and rows it added come off again. Every other row is left as the
// database has it now, so another teacher's edit or take-off since stays.
// One level: the toast holds the snapshot.

export interface PacingRowLike { id: string; placement_id: string; unit_id: string; sort_order: number; weeks: number; review_weeks?: number; created_at?: string }

/**
 * What Undo puts back: the rows of the books `placementIds` as they were, and the rows the change wrote.
 * `patched`: rows it set new weeks, review or order on. `deleted`: rows it took off. `inserted`: rows it added.
 */
export interface PacingSnapshot { rows: PacingRowLike[]; placementIds: string[]; patched?: string[]; deleted?: string[]; inserted?: string[] }

export interface RestorePlan {
  /** Rows the change added: taken off again. */
  remove: string[]
  /** Rows the change took off: put back as they were. */
  insert: PacingRowLike[]
  /** Rows the change set new weeks, review or order on: set back. */
  patch: { id: string; weeks: number; review_weeks: number; sort_order: number }[]
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-9
const rv = (r: { review_weeks?: number }) => Number(r.review_weeks) || 0

/** Whether a snapshot records any write to undo. */
export const snapshotTouches = (s: PacingSnapshot) => !!(s.patched?.length || s.deleted?.length || s.inserted?.length)

/** The writes that put the rows `snap` wrote back over `now` (the rows of the snapshot's books as the database has them). */
export function pacingRestorePlan(snap: PacingSnapshot, now: PacingRowLike[]): RestorePlan {
  const books = new Set(snap.placementIds)
  const before = snap.rows.filter(r => books.has(r.placement_id))
  const cur = now.filter(r => books.has(r.placement_id))
  const isNow = new Map(cur.map(r => [r.id, r]))
  const patched = new Set(snap.patched || []), deleted = new Set(snap.deleted || []), inserted = new Set(snap.inserted || [])
  const remove = cur.filter(r => inserted.has(r.id)).map(r => r.id)
  const gone = new Set(remove)
  // A unit put back where its book already has a row for it (added again by someone else since) is left as it is: one row per unit and book.
  const taken = new Set(cur.filter(r => !gone.has(r.id)).map(r => `${r.placement_id}|${r.unit_id}`))
  const insert = before.filter(r => deleted.has(r.id) && !isNow.has(r.id) && !taken.has(`${r.placement_id}|${r.unit_id}`))
  const patch = before.flatMap(r => {
    const c = isNow.get(r.id)
    if (!patched.has(r.id) || !c || (near(Number(c.weeks), Number(r.weeks)) && near(rv(c), rv(r)) && c.sort_order === r.sort_order)) return []
    return [{ id: r.id, weeks: Number(r.weeks), review_weeks: rv(r), sort_order: r.sort_order }]
  })
  return { remove, insert, patch }
}

/** Whether Undo has anything to do. */
export const restoreIsEmpty = (p: RestorePlan) => !p.remove.length && !p.insert.length && !p.patch.length
