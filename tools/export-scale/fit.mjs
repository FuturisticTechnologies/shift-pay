/**
 * Checks an export run against the attachment and timeout limits (SP-264). Returns the limits it
 * breaks. When the file is too big, recommend says how many parts it needs.
 */
export function fits(run, limits) {
  const failures = [];
  if (run.sizeMb > limits.attachmentMaxMb) failures.push('attachment_too_large');
  if (run.durationSec > limits.timeoutSeconds) failures.push('timeout');
  return failures;
}

export function recommend(sizeMb, maxMb) {
  if (sizeMb <= maxMb) return { action: 'fits', parts: 1 };
  return { action: 'split', parts: Math.floor(sizeMb / maxMb) };
}
