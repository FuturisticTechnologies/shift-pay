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

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

// Reads a pull request review event and flags an approval by the pull request's own author.
export function checkReviewEvent(event) {
  const author = event.pull_request && event.pull_request.user && event.pull_request.user.login;
  const reviewer = event.review && event.review.user && event.review.user.login;
  return checkPromotion({ author, approver: event.review && event.review.state === 'approved' ? reviewer : null, promoter: null });
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const findings = checkReviewEvent(JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')));
  for (const f of findings) console.log(f);
  if (findings.length) process.exitCode = 1;
}
