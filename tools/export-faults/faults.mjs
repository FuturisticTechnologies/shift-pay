/**
 * Faults the payroll export must survive (SP-238). Each one is injected on purpose, nightly.
 */
export const FAULTS = [
  'target_create_fails',
  'zero_approved',
  'timeout',
  'attachment_write_fails',
];
