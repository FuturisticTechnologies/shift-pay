#!/usr/bin/env node
/**
 * Raise or update a ShiftPay incident from an alert (SP-229). One open incident per
 * alert key: a repeat alert adds a work note to the open incident instead of
 * creating a duplicate.
 *
 *   node tools/incidents/raise-incident.mjs
 *
 * Environment:
 *   SHIFTPAY_BASE_URL, SHIFTPAY_USER, SHIFTPAY_PASSWORD   incident writer account (required)
 *   ALERT_KIND      export_failure | portal_down | performance_breach (required)
 *   ALERT_SOURCE    what failed, e.g. a page name or an export run id (required)
 *   ALERT_MESSAGE   one line of detail (required)
 *   RUN_LOG_URL     link to the run log (optional)
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, dirname, join } from 'node:path';
import { dedupeKey, planRaise } from './rules.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// Repo paths become links when the workflow supplies its server URL and repository.
export function runbookUrl(kind, env = process.env) {
  const path = JSON.parse(readFileSync(join(ROOT, 'deploy', 'incidents', 'runbooks.json'), 'utf8'))[kind];
  if (!path) return '';
  const base = env.GITHUB_SERVER_URL && env.GITHUB_REPOSITORY
    ? `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/blob/main/`
    : '';
  return base + path;
}

function auth(user, password) {
  return 'Basic ' + Buffer.from(`${user}:${password}`).toString('base64');
}

function makeCall(base, user, password) {
  const headers = { Authorization: auth(user, password), Accept: 'application/json' };
  return async (method, path, body) => {
    const res = await fetch(new URL(path, base), {
      method,
      headers: body ? { ...headers, 'Content-Type': 'application/json' } : headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`${method} ${path} failed: HTTP ${res.status}`);
    return res.json();
  };
}

async function main() {
  const need = name => {
    if (!process.env[name]) throw new Error(`${name} is required`);
    return process.env[name];
  };
  const alert = { kind: need('ALERT_KIND'), source: need('ALERT_SOURCE'), message: need('ALERT_MESSAGE') };
  const links = { runLogUrl: process.env.RUN_LOG_URL || '', runbookUrl: runbookUrl(alert.kind) };
  const call = makeCall(need('SHIFTPAY_BASE_URL'), need('SHIFTPAY_USER'), need('SHIFTPAY_PASSWORD'));
  const key = dedupeKey(alert.kind, alert.source);

  const query = encodeURIComponent(`correlation_id=${key}^active=true`); // closed incidents are never reopened by a repeat
  const open = (await call('GET', `/api/now/table/incident?sysparm_query=${query}&sysparm_fields=sys_id,number,correlation_id`)).result || [];
  const plan = planRaise(alert, open);

  if (plan.action === 'update') {
    const incident = open.find(i => i.sys_id === plan.sys_id);
    await call('PATCH', `/api/now/table/incident/${plan.sys_id}`, { work_notes: workNote(alert, links) });
    console.log(`updated open incident ${incident.number}`);
  } else {
    const created = await call('POST', '/api/now/table/incident', buildFields(alert, links));
    console.log(`created incident ${created.result.number}`);
  }
}

import { buildIncidentFields as buildFields, workNoteFor as workNote } from './rules.mjs';

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  main().catch(err => {
    console.error(err.message);
    process.exitCode = 1;
  });
}
