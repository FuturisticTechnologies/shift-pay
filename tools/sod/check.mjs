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
