// Only digits and lower-case letters, so every database collation sorts them the same way
const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';

/**
 * A key that sorts strictly between two others ('' = start, null = end), so
 * moving a playlist item rewrites one row. Keys never end in the lowest digit,
 * which guarantees there is always room in front of them.
 */
export function keyBetween(before: string, after: string | null): string {
  if (after !== null) {
    let shared = 0;
    while ((before[shared] ?? DIGITS[0]) === after[shared]) shared++;
    if (shared > 0) return after.slice(0, shared) + keyBetween(before.slice(shared), after.slice(shared));
  }
  const low = before ? DIGITS.indexOf(before[0]) : 0;
  const high = after !== null ? DIGITS.indexOf(after[0]) : DIGITS.length;
  if (high - low > 1) return DIGITS[Math.round((low + high) / 2)];
  if (after !== null && after.length > 1) return after[0];
  return DIGITS[low] + keyBetween(before.slice(1), null);
}
