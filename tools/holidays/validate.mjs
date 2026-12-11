/**
 * Holiday file check (SP-236). Rejects a holiday file before it reaches the import set:
 * a malformed or impossible date, an empty name, or a date that appears twice.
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

// A date that only looks right: 2027-02-30 matches the pattern but is not a real day.
function isRealDate(s) {
  const d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}

export function validateRows(rows, year) {
  const errors = [];
  const seen = new Set();
  for (const r of rows) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date) || !isRealDate(r.date)) {
      errors.push({ line: r.line, reason: 'date must be a real date in YYYY-MM-DD' });
      continue;
    }
    if (year && r.date.slice(0, 4) !== String(year)) errors.push({ line: r.line, reason: `date ${r.date} is not in ${year}` });
    if (!r.name) errors.push({ line: r.line, reason: 'name is empty' });
    if (seen.has(r.date)) errors.push({ line: r.line, reason: `duplicate date ${r.date}` });
    seen.add(r.date);
  }
  return errors;
}
