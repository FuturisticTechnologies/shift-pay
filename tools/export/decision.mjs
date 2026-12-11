/**
 * Decides whether a re-run may go ahead (SP-252). It refuses for a non-admin, for a missing reason,
 * and for any line that would duplicate a pay line already in the payroll file.
 */
import { assertAdmin, requireReason } from './guard.mjs';

export function rerunDecision({ user, reason, preview }) {
  const reasons = [];
  try { assertAdmin(user); } catch (e) { reasons.push('not_admin'); }
  try { requireReason(reason); } catch (e) { reasons.push('no_reason'); }
  if (preview.duplicates.length > 0) reasons.push('would_duplicate');
  return { allowed: reasons.length === 0, reasons };
}
