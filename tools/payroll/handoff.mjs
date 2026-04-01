/**
 * Checks an exported payroll CSV against the agreed layout (SP-258). A header change is reported as
 * header_changed. The layout fixes the delimiter, so a file written with another one is refused.
 */
export function checkLayout(csvText, layout) {
  const lines = csvText.split(/\r?\n/).filter(Boolean);
  if (lines.length === 0) return ['empty_file'];
  const header = lines[0].split(',');
  return header.join('|') === layout.header.join('|') ? [] : ['header_changed'];
}
