/**
 * Converts an amount in minor units at a rate (SP-266). The result is rounded half up to the nearest
 * minor unit, so a converted total is never a fraction of a paisa or cent.
 */
export function convertMinor(amountMinor, rate) {
  return Math.round(amountMinor * rate);
}
