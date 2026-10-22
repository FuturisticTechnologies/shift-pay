#!/usr/bin/env node
/**
 * Reinstall the last known-good ShiftPay app version after a failed post-deploy check.
 *
 *   node tools/rollback/rollback.mjs [knownGoodFile]     (default: deploy/known-good.json)
 *
 * Environment:
 *   SHIFTPAY_ROLLBACK_INSTALL  install command for one app version. Must contain
 *                              {version}, replaced by the recorded version. Run without
 *                              a shell, so the version is always a single argument.
 *   NOTIFY_WEBHOOK_URL         optional. Receives { text } when the rollback ends.
 *
 * Never rolls back customer data or configuration. The install command installs an
 * app version only, and its update set must not carry data or sys_properties.
 * Nothing in this file reads or writes either.
 */
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const RTO_MINUTES = 15;

// Decide what to roll back to. Throws when no version is recorded: a rollback with
// no target must fail loudly rather than guess.
export function planRollback(knownGood) {
  const version = knownGood && typeof knownGood.version === 'string' ? knownGood.version.trim() : '';
  if (!version) {
    throw new Error('No known-good version recorded in deploy/known-good.json; refusing to roll back.');
  }
  return { version, commit: knownGood.commit || null };
}

// Turn the install template into argv. No shell is involved, so a version string
// can never be read as shell syntax.
export function buildInstallArgv(template, version) {
  if (!template || !template.trim()) throw new Error('SHIFTPAY_ROLLBACK_INSTALL is not set.');
  if (!template.includes('{version}')) throw new Error('SHIFTPAY_ROLLBACK_INSTALL must contain {version}.');
  return template.trim().split(/\s+/).map(part => part.replaceAll('{version}', version));
}

export function elapsedMinutes(startMs, endMs) {
  return (endMs - startMs) / 60000;
}

