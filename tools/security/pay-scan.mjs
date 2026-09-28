/**
 * Pay-value scan (SP-239). Flags lines that look like a pay amount, so pay values do not reach
 * logs or test evidence unnoticed. It reports where a value is, never the value itself.
 */
const CURRENCY = /(₹|£|\$|€|\b(INR|GBP|USD|EUR)\b)\s?\d[\d,]*(\.\d{1,2})?/i;

export function scanText(text) {
  const hits = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (CURRENCY.test(line)) hits.push({ line: i + 1, kind: 'currency' });
  });
  return hits;
}
