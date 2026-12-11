/**
 * Checks an exported payroll CSV against the agreed layout (SP-258). A header change is reported as
 * header_changed. The layout fixes the delimiter, so a file written with another one is reported as
 * delimiter_changed.
 */
export function checkLayout(csvText, layout) {
  const lines = csvText.split(/\r?\n/).filter(Boolean);
  if (lines.length === 0) return ['empty_file'];
  const problems = [];
  if (!lines[0].includes(layout.delimiter)) problems.push('delimiter_changed');
  const header = lines[0].split(layout.delimiter);
  if (header.join('|') !== layout.header.join('|')) problems.push('header_changed');
  return problems;
}
