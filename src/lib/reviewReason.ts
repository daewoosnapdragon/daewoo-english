// Why a student is flagged for review: the first "⚠️ Needs review …: <reason>"
// line in their notes. Shown on the Students page review list and on the
// student's page.
export function reviewReason(notes: string | null | undefined): string {
  return (notes || '').match(/⚠️ Needs review[^:\n]*:\s*(.+?)$/m)?.[1]?.trim() || ''
}
