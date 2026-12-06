/**
 * Second-approver rule for rate and catalogue changes on hosted instances (SP-248). A change is
 * requested with its before and after values, and takes effect only once someone other than the
 * requester approves it.
 */
export function requestChange({ requestedBy, kind, before, after, effectiveDate }) {
  if (!requestedBy || !kind || before === undefined || after === undefined || !effectiveDate) {
    throw new Error('change is missing a field');
  }
  return { requestedBy, kind, before, after, effectiveDate };
}

export function approve(change, approver, now) {
  if (!approver) throw new Error('approver is required');
  if (approver === change.requestedBy) throw new Error('the requester cannot approve their own change');
  return { ...change, approvedBy: approver, approvedOn: now };
}
