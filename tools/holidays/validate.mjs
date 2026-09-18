/**
 * Holiday file check (SP-236). Rejects a holiday file before it reaches the import set:
 * a malformed or missing date, an empty name, or a date that appears twice.
 */
export function parseRows(text) {
  const rows = [];
  text.split(/\r?\n/).slice(1).forEach((line, i) => {
    if (!line.trim()) return;
    const [date, ...name] = line.split(',');
    rows.push({ line: i + 2, date: (date || '').trim(), name: name.join(',').trim() });
  });
  return rows;
}

export function validateRows(rows) {
  const errors = [];
  const seen = new Set();
  for (const r of rows) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) {
      errors.push({ line: r.line, reason: 'date must be YYYY-MM-DD' });
      continue;
    }
    if (!r.name) errors.push({ line: r.line, reason: 'name is empty' });
    if (seen.has(r.date)) errors.push({ line: r.line, reason: `duplicate date ${r.date}` });
    seen.add(r.date);
  }
  return errors;
}
