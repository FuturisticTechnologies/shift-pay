/**
 * Off-boarding plan (SP-255). Archive every data table and its CSV attachments first, then check the
 * archive, uninstall, and confirm nothing is left behind. An inventory missing a category is refused,
 * because an unlisted category would be left behind silently.
 */
const CATEGORIES = ['tables', 'attachments', 'jobs', 'notifications', 'roles'];

export function offboardPlan(inventory) {
  const missing = CATEGORIES.filter(c => !Array.isArray(inventory[c]));
  if (missing.length) throw new Error('inventory missing: ' + missing.join(', '));
  return [
    { step: 'archive', tables: inventory.tables.filter(t => t.archive).map(t => t.name) },
    { step: 'archive_attachments', kinds: inventory.attachments },
    { step: 'verify_archive' },
    { step: 'uninstall' },
    { step: 'check_leftovers', kinds: ['jobs', 'notifications', 'roles'] },
  ];
}
