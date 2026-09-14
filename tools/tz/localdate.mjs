/**
 * The calendar date a user in a zone sees for an instant (SP-249). Returns YYYY-MM-DD in that zone,
 * so the daylight-saving switch and the year end are judged on the user's own clock.
 */
const FORMAT = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' });

export function localDate(isoInstant, zone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(isoInstant));
}
