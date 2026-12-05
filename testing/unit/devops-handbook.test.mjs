import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

/**
 * SP-230: every repo file the DevOps handbook links to must exist, and every workflow
 * the handbook names must be a real file, so the handbook cannot drift from the repo.
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const HANDBOOK = readFileSync(join(ROOT, 'docs', 'devops-handbook.md'), 'utf8');

test('every backticked repo path in the handbook exists', () => {
  const paths = [...HANDBOOK.matchAll(/`((?:docs|tools|testing|demo|deploy|infra|\.github)\/[^`\s]+)`/g)].map(m => m[1]);
  assert.ok(paths.length > 0, 'expected the handbook to name repo paths');
  for (const p of paths) assert.ok(existsSync(join(ROOT, p)), `handbook names ${p}, which does not exist`);
});

test('every workflow the handbook names is a real workflow file', () => {
  const real = new Set(readdirSync(join(ROOT, '.github', 'workflows')));
  const named = [...HANDBOOK.matchAll(/`([a-z0-9-]+\.yml)`/g)].map(m => m[1]);
  assert.ok(named.length > 0);
  for (const w of named) assert.ok(real.has(w), `handbook names ${w}, which is not in .github/workflows`);
});

test('every workflow file is listed in the handbook', () => {
  for (const w of readdirSync(join(ROOT, '.github', 'workflows'))) {
    assert.ok(HANDBOOK.includes(`\`${w}\``), `${w} is missing from the workflow table`);
  }
});
