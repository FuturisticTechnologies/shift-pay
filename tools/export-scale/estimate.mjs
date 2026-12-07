/**
 * Estimated export file size for a large organisation (SP-264). Rows are employees times the rows each
 * employee writes in the month. Returns megabytes.
 */
export function estimateMb(employees, rowsPerEmployee, bytesPerRow) {
  return (employees * rowsPerEmployee * bytesPerRow) / (1024 * 1024);
}
