/**
 * Segregation of duties (SP-244). Nobody approves their own pull request or promotes their own
 * release. A change to the pipeline definitions needs two approvers who are not its author.
 */
export function checkPromotion({ author, approver, promoter }) {
  const out = [];
  if (approver === author) out.push('self_approval');
  if (promoter === author) out.push('self_promotion');
  return out;
}

export const PIPELINE_PATHS = ['infra/pipeline/', '.github/workflows/', '.github/CODEOWNERS'];

export function pipelineChangeNeedsTwo(changedFiles, approvers, author) {
  const touches = changedFiles.some(f => PIPELINE_PATHS.some(p => f.startsWith(p)));
  if (!touches) return [];
  const others = approvers.filter(a => a !== author);
  return others.length < 2 ? ['pipeline_change_needs_second_reviewer'] : [];
}

// Approval and promotion history as CSV, for the audit pack. Times are as given; nothing is inferred.
export function exportHistory(events) {
  const head = 'time,type,actor,subject';
  return [head, ...events.map(e => [e.time, e.type, e.actor, e.subject].join(','))].join('\n') + '\n';
}
