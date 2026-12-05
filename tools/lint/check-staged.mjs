#!/usr/bin/env node
/**
 * House-rules check for ShiftPay (SP-228). Blocks a commit that contains gs.log,
 * gs.print or a hard-coded sys_id in widget, Script Include or one-time source.
 * CI runs the same check on every tracked file, so the hook and CI agree.
 *
 *   node tools/lint/check-staged.mjs          staged content (pre-commit hook)
 *   node tools/lint/check-staged.mjs --all    every tracked file (CI)
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, dirname, join } from 'node:path';
import { findViolations, isSourcePath } from './rules.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

// Staged mode reads the index, so the check sees what the commit would contain,
// not whatever is in the working tree.
function sourceFiles(all) {
  const listing = all
    ? git(['ls-files', '-z'])
    : git(['diff', '--cached', '--name-only', '--diff-filter=ACM', '-z']);
  return listing.split('\0').filter(Boolean).filter(isSourcePath);
}

function contentOf(file, all) { // worktree for --all, index for staged
  return all ? readFileSync(join(ROOT, file), 'utf8') : git(['show', `:${file}`]);
}

export function allowed(violation, allowlist) {
  const file = violation.file.replace(/\\/g, '/');
  return allowlist.some(entry => entry.file === file && entry.rule === violation.rule);
}

function main() {
  const all = process.argv.includes('--all');
  const allowlist = JSON.parse(readFileSync(join(ROOT, 'tools', 'lint', 'allowlist.json'), 'utf8'));
  const files = sourceFiles(all);
  const violations = files
    .flatMap(file => findViolations(file, contentOf(file, all)))
    .filter(v => !allowed(v, allowlist));

  if (violations.length === 0) {
    console.log(`house rules: clean (${files.length} source file(s) checked)`);
    return;
  }
  for (const v of violations) console.error(`${v.file}:${v.line}: ${v.rule}: ${v.message}`);
  console.error(`house rules: ${violations.length} violation(s). Fix them, or add a reasoned entry to tools/lint/allowlist.json.`);
  process.exitCode = 1;
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) main();
