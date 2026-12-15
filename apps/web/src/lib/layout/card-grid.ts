/**
 * Column classes for a grid of dashboard cards, chosen by card count so every
 * row is full at each breakpoint (phone 1, tablet 2, wide 3 or 4).
 * A lone card on the last row spans the row instead of leaving a gap.
 */
export function cardGridColumns(count: number): string {
  if (count <= 1) return "";
  if (count === 2) return "md:grid-cols-2";
  if (count === 3) {
    return "md:grid-cols-2 md:[&>*:last-child]:col-span-2 xl:grid-cols-3 xl:[&>*:last-child]:col-span-1";
  }
  if (count % 4 === 0) return "md:grid-cols-2 2xl:grid-cols-4";
  if (count % 3 === 0) return "md:grid-cols-2 md:[&>*:last-child:nth-child(odd)]:col-span-2 xl:grid-cols-3 xl:[&>*:last-child:nth-child(odd)]:col-span-1";
  // Any other count: two columns, and an odd last card spans the row.
  return "md:grid-cols-2 md:[&>*:last-child:nth-child(odd)]:col-span-2";
}
