#!/usr/bin/env node
/**
 * Looks up the SPF, DKIM and DMARC records for the sending domain and prints the findings (SP-242).
 * Exits 1 when any record is missing or not enforcing.
 */
import { resolveTxt } from 'node:dns/promises';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, dirname, join } from 'node:path';
import { evaluateRecords } from './evaluate.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

async function txt(name) {
  try {
    const chunks = await resolveTxt(name);
    return chunks.map(c => c.join('')).join(' ');
  } catch (err) {
    if (err.code === 'ENOTFOUND' || err.code === 'ENODATA') return null;
    throw err;
  }
}

export async function lookup(cfg) {
  return {
    spf: await txt(cfg.domain),
    dkim: await txt(`${cfg.dkim_selector}._domainkey.${cfg.domain}`),
    dmarc: await txt(`_dmarc.${cfg.domain}`),
  };
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const cfg = JSON.parse(readFileSync(join(ROOT, 'deploy', 'email', 'config.json'), 'utf8'));
  const findings = evaluateRecords(await lookup(cfg));
  for (const f of findings) console.log(f);
  if (findings.length) process.exitCode = 1;
}
