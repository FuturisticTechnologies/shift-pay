/**
 * Formats an amount in minor units for the CSV (SP-266). Two decimal places for every currency. INR
 * groups the integer part in lakhs (xx,xx,xxx); GBP and USD group in thousands.
 */
function group(intText, currency) {
  if (currency !== 'INR') return intText.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const last3 = intText.slice(-3);
  const rest = intText.slice(0, -3);
  return rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3 : last3;
}

export function formatAmount(minor, currency) {
  const major = Math.trunc(Math.abs(minor) / 100);
  const frac = String(Math.abs(minor) % 100).padStart(2, '0');
  return (minor < 0 ? '-' : '') + group(String(major), currency) + '.' + frac;
}
