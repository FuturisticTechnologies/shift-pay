import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { fakeGlide } from './fake-glide.mjs';

/**
 * SP-39 — Backfill semantics onto existing catalogue rows, exercised offline by running
 * the real One Time Scripts/backfill-shift-type-semantics.js source in a sandbox.
 *
 *   node --test "testing/unit/*.test.mjs"
 *
 * Jira SP-39: "Run as a Fix Script rather than a background script, so the scope it will
 * run in is readable before anything executes."
 *
 *   AC-1  it is a dry run unless explicitly switched off
 *   AC-2  its map agrees with the README's Shift Type table, code for code
 *   AC-3  a live run sets the four semantic columns for every mapped name
 *   AC-4  colour is set only where it is blank; an existing colour is kept
 *   AC-5  an unmapped name is left untouched and reported
 *   AC-6  names match exactly; a near-miss spelling is unmapped
 *   AC-7  a second run changes nothing
 *   AC-8  a later manual edit is overwritten by a re-run (current behaviour, recorded)
 *   AC-9  inactive rows are backfilled too (onlyActive is false)
 *
 * The script is read from disk and run unchanged, except that the live-run tests switch
 * `dryRun` off in the source text, which is the one switch a real operator flips.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const SCRIPT = path.join(ROOT, 'One Time Scripts', 'backfill-shift-type-semantics.js');
const README = path.join(ROOT, 'README.md');
const TABLE = 'x_1995110_shift_0_shift_type';

const source = fs.readFileSync(SCRIPT, 'utf8');

/** The script's own MAP, parsed from its source: name -> semantics. */
function scriptMap(text = source) {
  const re = /'([^']+)':\s*\{\s*oc_role:\s*'(\w+)',\s*weekday:\s*(true|false),\s*weekend:\s*(true|false),\s*category:\s*'(\w+)',\s*color:\s*'(#[0-9A-Fa-f]{6})'/g;
  const out = {};
  let m;
  while ((m = re.exec(text)) !== null) {
    out[m[1]] = { oc_role: m[2], weekday: m[3] === 'true', weekend: m[4] === 'true', category: m[5], color: m[6] };
  }
  return out;
}

/** A catalogue row as it stands before the backfill: semantics blank, colour as given. */
function unbackfilled(name, sysId, color = '') {
  return {
    sys_id: sysId, name, active: true, oc_role: '', allow_weekday: '', allow_weekend_holiday: '',
    day_category: '', color_hex: color,
  };
}

/** Run the script over the given rows. Returns the rows (mutated), the log lines, and warnings. */
function runScript(rows, { live = false } = {}) {
  const tables = { [TABLE]: rows.map((r) => ({ ...r })) };
  const Base = fakeGlide(tables);
  const logs = [];
  const warnings = [];
  const gs = {
    info: (m) => logs.push(m),
    warn: (m) => warnings.push(m),
  };
  // A real GlideRecord stages setValue() on the record and only persists it on update().
  // Without this staging, a dry run would look like it wrote, because the fake writes through.
  function GlideRecord(table) {
    const g = new Base(table);
    let pending = {};
    const realNext = g.next;
    g.next = () => {
      pending = {};
      return realNext();
    };
    g.setValue = (field, value) => {
      pending[field] = value;
    };
    g.update = () => {
      const id = g.getUniqueValue();
      const row = tables[TABLE].find((r) => r.sys_id === id);
      Object.assign(row, pending);
      pending = {};
      return id;
    };
    g.isValidField = () => true;
    return g;
  }
  let text = source;
  if (live) {
    assert.equal(text.split('dryRun: true').length, 2, 'the dryRun switch must appear exactly once');
    text = text.replace('dryRun: true', 'dryRun: false');
  }
  const sandbox = { GlideRecord, gs };
  vm.createContext(sandbox);
  vm.runInContext(text, sandbox, { filename: SCRIPT });
  return { rows: tables[TABLE], logs, warnings };
}

function byName(rows, name) {
  return rows.find((r) => r.name === name);
}

describe('SP-39 AC-1: a dry run unless explicitly switched off', () => {
  test('the script ships with dryRun on', () => {
    assert.equal(source.split('dryRun: true').length, 2);
  });

  test('a dry run changes no row and logs what it would do', () => {
    const rows = [unbackfilled('UK', 'uk'), unbackfilled('CO', 'co')];
    const before = JSON.stringify(rows);
    const out = runScript(rows);
    assert.equal(JSON.stringify(out.rows), before, 'no row was written');
    assert.ok(out.logs.some((l) => l.includes('[dryRun] would update "UK"')));
    assert.ok(out.logs.some((l) => l.includes('dryRun=true')));
  });
});

/** README "Active shift types" rows: name -> [oc_role, weekday, weekend, category], with ⚠ markers stripped. */
function readmeTable() {
  const text = fs.readFileSync(README, 'utf8');
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const cells = line.split('|').slice(1, -1).map((c) => c.replace(/\*\*/g, '').replace('⚠', '').trim());
    if (cells.length !== 5 || !['none', 'grants_co', 'consumes_co'].includes(cells[1])) continue;
    out[cells[0]] = [cells[1], cells[2] === 'yes', cells[3] === 'yes', cells[4]];
  }
  return out;
}

describe('SP-39 AC-2: the map agrees with the README table', () => {
  test('the script map and the README table name the same nine shift types', () => {
    const map = scriptMap();
    const readme = readmeTable();
    assert.equal(Object.keys(map).length, 9, 'nine mapped names');
    assert.deepEqual(Object.keys(readme).sort(), Object.keys(map).sort());
  });

  test('every map value equals its README row, so the three ⚠ data defects are reproduced, not fixed', () => {
    const map = scriptMap();
    const readme = readmeTable();
    for (const [code, [role, wd, we, cat]] of Object.entries(readme)) {
      const m = map[code];
      assert.deepEqual([m.oc_role, m.weekday, m.weekend, m.category], [role, wd, we, cat], code);
    }
  });

  test('the three known defects are the ones the README flags', () => {
    const readme = readmeTable();
    assert.equal(readme['L'][2], true, 'L allows weekend/holiday (⚠, TC-SP-005)');
    assert.equal(readme['Not Eligible'][2], true, 'Not Eligible allows weekend/holiday (⚠, TC-SP-005)');
    assert.equal(readme['CO'][3], 'holiday', 'CO is in the holiday category (⚠)');
  });
});

describe('SP-39 AC-3 / AC-4: a live run sets the semantics, and colour only where blank', () => {
  test('a live run sets all four semantic columns for every mapped name', () => {
    const rows = [unbackfilled('UK', 'uk'), unbackfilled('OC + CO', 'occo')];
    const out = runScript(rows, { live: true });
    const uk = byName(out.rows, 'UK');
    assert.equal(uk.oc_role, 'none');
    assert.equal(uk.allow_weekday, true);
    assert.equal(uk.allow_weekend_holiday, false);
    assert.equal(uk.day_category, 'regular');
    const occo = byName(out.rows, 'OC + CO');
    assert.equal(occo.oc_role, 'grants_co');
    assert.equal(occo.allow_weekday, false);
    assert.equal(occo.day_category, 'holiday');
  });

  test('colour is seeded where blank', () => {
    const out = runScript([unbackfilled('CO', 'co')], { live: true });
    assert.equal(byName(out.rows, 'CO').color_hex, '#0E7490');
    assert.ok(out.logs.some((l) => l.includes('colorsSet=1')));
  });

  test('an existing colour is kept, even when it differs from the seed', () => {
    const out = runScript([unbackfilled('UK', 'uk', '#ABCDEF')], { live: true });
    assert.equal(byName(out.rows, 'UK').color_hex, '#ABCDEF');
    assert.ok(out.logs.some((l) => l.includes('colorsSet=0')));
  });

  test('a live run reports matched and updated counts', () => {
    const out = runScript([unbackfilled('UK', 'uk'), unbackfilled('US', 'us')], { live: true });
    assert.ok(out.logs.some((l) => l.includes('dryRun=false, matched=2, updated=2')));
  });
});

describe('SP-39 AC-5 / AC-6: unmapped names are left alone and reported', () => {
  test('an unmapped name is untouched and produces a warning', () => {
    const before = unbackfilled('Retired shift', 'old', '#111111');
    const out = runScript([before], { live: true });
    const after = byName(out.rows, 'Retired shift');
    assert.equal(after.oc_role, '');
    assert.equal(after.color_hex, '#111111');
    assert.ok(out.warnings.some((w) => w.includes('No mapping for shift type "Retired shift"')));
  });

  test('names match exactly: a lower-case near miss is unmapped', () => {
    const out = runScript([unbackfilled('oc + co', 'near')], { live: true });
    assert.equal(byName(out.rows, 'oc + co').oc_role, '');
    assert.ok(out.warnings.some((w) => w.includes('oc + co')));
  });

  test('skipped rows are counted', () => {
    const out = runScript([unbackfilled('UK', 'uk'), unbackfilled('Retired', 'old')], { live: true });
    assert.ok(out.logs.some((l) => l.includes('matched=1') && l.includes('skipped=1')));
  });
});

describe('SP-39 AC-7 / AC-8: re-running', () => {
  test('a second live run changes no value', () => {
    const first = runScript([unbackfilled('UK', 'uk'), unbackfilled('CO', 'co')], { live: true });
    const second = runScript(first.rows, { live: true });
    assert.deepEqual(second.rows, first.rows);
  });

  test('a re-run overwrites a later manual edit to a mapped row (recorded current behaviour)', () => {
    const first = runScript([unbackfilled('UK', 'uk')], { live: true });
    const edited = first.rows.map((r) => ({ ...r, allow_weekday: false }));
    const rerun = runScript(edited, { live: true });
    assert.equal(byName(rerun.rows, 'UK').allow_weekday, true, 'the map value is reasserted');
  });
});

describe('SP-39 AC-9: inactive rows are backfilled too', () => {
  test('an inactive mapped row gets its semantics', () => {
    const inactive = { ...unbackfilled('OC', 'oc'), active: false };
    const out = runScript([inactive], { live: true });
    assert.equal(byName(out.rows, 'OC').oc_role, 'none');
    assert.equal(byName(out.rows, 'OC').day_category, 'holiday');
  });
});
