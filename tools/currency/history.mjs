/**
 * A currency or rate change must never alter the totals of a past, closed month (SP-266). Compares the
 * totals of each closed month before and after the change and returns the months that moved.
 */
export function pastTotalsUnchanged(before, after, closedMonths) {
  const moved = closedMonths.filter(m => before[m] !== after[m]);
  return { unchanged: moved.length === 0, moved };
}
