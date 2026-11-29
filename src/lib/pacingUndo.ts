// ─── Class plans: Undo after a change to a class's plan rows ─────────────
// Before a change (a drag, units taken off, the sidebar's Save) the page keeps
// the books' plan rows as they were. Undo compares them with the rows the
// database has now and works out the writes that put them back: rows taken off
// go back in (same id, order, weeks and review), rows changed get their old
// weeks, review and order, and rows the change added come off again. A row is
// only taken off when the change itself added its unit, so a unit another
// teacher added in the meantime stays. One level: the toast holds the snapshot.

export interface PacingRowLike { id: string; placement_id: string; unit_id: string; sort_order: number; weeks: number; review_weeks?: number; created_at?: string }

/** What Undo puts back: the rows of the books `placementIds` as they were, and the units the change added (empty for a drag or a take-off). */
export interface PacingSnapshot { rows: PacingRowLike[]; placementIds: string[]; addedUnitIds?: string[] }

export interface RestorePlan {
  /** Rows the change added: taken off again. */
  remove: string[]
  /** Rows the change took off: put back as they were. */
  insert: PacingRowLike[]
  /** Rows still there whose weeks, review or order changed: set back. */
  patch: { id: string; weeks: number; review_weeks: number; sort_order: number }[]
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-9
const rv = (r: { review_weeks?: number }) => Number(r.review_weeks) || 0

/** The writes that put `before` back over `now` (both the rows of the snapshot's books). */
export function pacingRestorePlan(snap: PacingSnapshot, now: PacingRowLike[]): RestorePlan {
  const books = new Set(snap.placementIds)
  const before = snap.rows.filter(r => books.has(r.placement_id))
  const cur = now.filter(r => books.has(r.placement_id))
  const was = new Map(before.map(r => [r.id, r]))
  const isNow = new Map(cur.map(r => [r.id, r]))
  const added = new Set(snap.addedUnitIds || [])
  const remove = cur.filter(r => !was.has(r.id) && added.has(r.unit_id)).map(r => r.id)
  const gone = new Set(remove)
  // A unit put back where its book already has a row for it (added again by someone else since) is left as it is: one row per unit and book.
  const taken = new Set(cur.filter(r => !gone.has(r.id)).map(r => `${r.placement_id}|${r.unit_id}`))
  const insert = before.filter(r => !isNow.has(r.id) && !taken.has(`${r.placement_id}|${r.unit_id}`))
  const patch = before.flatMap(r => {
    const c = isNow.get(r.id)
    if (!c || (near(Number(c.weeks), Number(r.weeks)) && near(rv(c), rv(r)) && c.sort_order === r.sort_order)) return []
    return [{ id: r.id, weeks: Number(r.weeks), review_weeks: rv(r), sort_order: r.sort_order }]
  })
  return { remove, insert, patch }
}

/** Whether Undo has anything to do. */
export const restoreIsEmpty = (p: RestorePlan) => !p.remove.length && !p.insert.length && !p.patch.length
