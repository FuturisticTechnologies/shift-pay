/**
 * Off-boarding plan (SP-255). Archive every data table and its CSV attachments first, then check the
 * archive, uninstall, and confirm nothing is left behind.
 */
export function offboardPlan(inventory) {
  return [
    { step: 'archive', tables: inventory.tables.filter(t => t.archive).map(t => t.name) },
    { step: 'archive_attachments', kinds: inventory.attachments },
    { step: 'verify_archive' },
    { step: 'uninstall' },
    { step: 'check_leftovers', kinds: ['jobs', 'notifications', 'roles'] },
  ];
}
