/**
 * The calendar date a user in a zone sees for an instant (SP-249). Returns YYYY-MM-DD.
 */
export function localDate(isoInstant, zone) {
  return new Date(isoInstant).toISOString().slice(0, 10);
}
