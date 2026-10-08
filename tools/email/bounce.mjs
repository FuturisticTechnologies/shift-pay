/**
 * Bounce-spike alert (SP-242). Fires when the share of notifications bounced in the window is
 * above the threshold. A window with nothing sent cannot spike.
 */
export function bounceSpike(sent, bounced, threshold) {
  if (sent === 0) return false;
  return bounced / sent > threshold;
}
