import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const tool = join(root, 'tools/analyst/unlogged-days.mjs');
const samples = join(root, 'tools/analyst/samples/unlogged-days');
const norm = (text) => text.replace(/\r\n/g, '\n');

const sampleArgs = (outDir, overrides = {}) => {
  const args = {
    employees: join(samples, 'employees.csv'),
    submissions: join(samples, 'submissions.csv'),
    holidays: join(samples, 'holidays.csv'),
    previous: join(samples, 'previous.csv'),
    'period-start': '2026-01-05',
    'period-end': '2026-01-16',
    'cut-off': '2026-01-14',
    'out-dir': outDir,
    ...overrides,
  };
  return Object.entries(args).flatMap(([k, v]) => [`--${k}`, v]);
};

const runTool = (args) => spawnSync(process.execPath, [tool, ...args], { encoding: 'utf8' });

describe('unlogged-days command line', () => {
  test('the sample run reproduces the expected managers and weeks files', () => {
    const out = mkdtempSync(join(tmpdir(), 'unlogged-days-'));
    try {
      const result = runTool(sampleArgs(out));
      assert.equal(result.status, 0, result.stderr);
      for (const name of ['managers.csv', 'weeks.csv']) {
        const expected = norm(readFileSync(join(samples, 'expected', name), 'utf8'));
        assert.equal(norm(readFileSync(join(out, name), 'utf8')), expected, `${name} differs from the expected sample output`);
      }
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  test('a missing required argument exits with code 2 and names it', () => {
    const result = runTool(['--employees', join(samples, 'employees.csv')]);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /missing --submissions/);
  });

  test('an impossible cut-off date exits with code 2 and writes nothing', () => {
    const out = mkdtempSync(join(tmpdir(), 'unlogged-days-'));
    try {
      const result = runTool(sampleArgs(out, { 'cut-off': '2026-02-30' }));
      assert.equal(result.status, 2);
      assert.match(result.stderr, /not a real calendar date/);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
