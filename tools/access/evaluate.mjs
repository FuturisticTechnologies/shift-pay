/**
 * Admin access check (SP-233). Admin logins on hosted instances go through SSO with MFA.
 * Local admin passwords are off except for one break-glass account held in the vault, and
 * any use of that account raises an alert.
 */
export function evaluate(snapshot, policy) {
  const out = [];
  const bg = policy.break_glass.account;
  for (const u of snapshot.admins) {
    const isBreakGlass = u.user_name === bg;
    if (!isBreakGlass && u.sso !== true) out.push({ kind: 'admin_without_sso', user: u.user_name });
    if (!isBreakGlass && u.mfa !== true) out.push({ kind: 'admin_without_mfa', user: u.user_name });
    if (u.local_password_enabled && !isBreakGlass) out.push({ kind: 'local_password_enabled', user: u.user_name });
    if (isBreakGlass && !(snapshot.vault_entries || []).includes(bg)) {
      out.push({ kind: 'break_glass_not_in_vault', user: bg });
    }
  }
  for (const login of snapshot.break_glass_logins || []) {
    out.push({ kind: 'break_glass_used', severity: 'high', at: login.at });
  }
  return out;
}

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

// Usage: node tools/access/evaluate.mjs <snapshot.json> <policy.json>. Exits 1 on any finding.
if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const [snapshotPath, policyPath] = process.argv.slice(2);
  const found = evaluate(JSON.parse(readFileSync(snapshotPath, 'utf8')), JSON.parse(readFileSync(policyPath, 'utf8')));
  for (const f of found) console.log(JSON.stringify(f));
  if (found.length) process.exitCode = 1;
}
