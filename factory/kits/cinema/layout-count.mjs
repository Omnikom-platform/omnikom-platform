// layout follows the count of valleys and cities, never a fixed 3 or 4.
// megaCols(n): the columns of the neighbourhoods menu for n valleys (city names stay on one line, so never more than 3 across).
export const megaCols = (n) => (n <= 3 ? Math.max(1, n) : Math.min(3, Math.ceil(n / 2)));
// tileSpan(n, k): the 12-column span of tile k of n in a valley's hub group, so every row is full.
// null = the group keeps its own composition in the stylesheet (n3 and n4, approved designs).
export const tileSpan = (n, k) => {
  if (n === 3 || n === 4) return null;
  const rest = n % 3, lastRow = n - rest;
  if (k < lastRow) return 4;
  return rest === 1 ? 12 : 6;
};
