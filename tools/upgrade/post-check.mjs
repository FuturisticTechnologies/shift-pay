/**
 * Post-upgrade check (SP-253). Reports each update the upgrade skipped, with guidance on what to
 * review. A skipped update means the customer's own change was kept, so someone has to look at it.
 */
export function skippedUpdates(updateSet) {
  return updateSet.filter(u => u.state === 'skipped').map(u => ({
    table: u.table,
    name: u.name,
    guidance: 'Compare the customer version with the new one and merge any fix the customer needs.',
  }));
}
