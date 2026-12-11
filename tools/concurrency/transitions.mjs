/**
 * Valid status transitions for a monthly timesheet (SP-261). An approved month is final.
 */
const ALLOWED = {
  draft: ['submitted'],
  submitted: ['approved', 'rejected'],
  rejected: ['submitted'],
  approved: [],
};

export function validTransition(from, to) {
  return (ALLOWED[from] || []).indexOf(to) !== -1;
}

export function canEdit(status) {
  return status === 'draft' || status === 'rejected';
}
