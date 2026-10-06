/**
 * Mail authentication check (SP-242). Reads the SPF, DKIM and DMARC records for the sending domain
 * and reports what would let a receiver reject or spoof notifications.
 */
export function evaluateRecords(records) {
  const findings = [];
  if (!records.spf) findings.push('spf_missing');
  else if (!records.spf.startsWith('v=spf1')) findings.push('spf_missing');
  if (!records.dkim || !records.dkim.includes('v=DKIM1')) findings.push('dkim_missing');
  if (!records.dmarc || !records.dmarc.includes('p=quarantine') && !records.dmarc.includes('p=reject')) {
    findings.push('dmarc_not_enforced');
  }
  return findings;
}
