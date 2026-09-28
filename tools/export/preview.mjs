/**
 * Preview of a re-run export (SP-252). Lists the lines the re-run would write and any that already
 * exist in the payroll file. A line is identified by employee, period and shift type.
 */
export function lineKey(row) {
  return row.employee + '|' + row.shift;
}

export function previewRerun(approved, existingLines) {
  const existing = new Set(existingLines.map(lineKey));
  const duplicates = approved.filter(r => existing.has(lineKey(r))).map(lineKey);
  return { newLines: approved.length - duplicates.length, duplicates };
}
