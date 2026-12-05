/**
 * SP-75 scenario runner: drives the real ShiftPayAggregator through each way a shift type's rate can
 * move after days were logged, and writes what it records as a CSV.
 *
 *   node analytics/SP-75-snapshot-rate/scenarios.mjs
 *
 * Output: analytics/SP-75-snapshot-rate/sample/scenario-results.csv
 *
 * Runs offline against Script Includes/ShiftPayAggregator.js via the repo's own vm loader and
 * in-memory GlideRecord. Nothing touches the instance.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadScriptInclude } from '../../testing/unit/load-script-include.mjs';
import { fakeGlide } from '../../testing/unit/fake-glide.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const USER = 'emp-1';
const DATE = '2026-10-10';

const baseCatalogue = () => [
  { sys_id: 'day', active: true, rate: '500', currency: 'INR' },
  { sys_id: 'oncall', active: true, rate: '1500', currency: 'INR' },
];

function instance(catalogue) {
  const days = [1, 2, 3].map((n) => ({
    sys_id: `d${n}`, u_user: USER, u_date: `2026-10-0${n + 7}`, u_shift_type: 'oncall',
  }));
  const tables = { day: days, cat: catalogue, sum: [] };
  const { ShiftPayAggregator } = loadScriptInclude(['ShiftPayAggregator'], {
    GlideRecord: fakeGlide(tables),
  });
  // A fresh aggregator per recompute, as each widget request builds its own.
  const recompute = () =>
    new ShiftPayAggregator({ userId: USER, dayTable: 'day', summaryTable: 'sum', catalogTable: 'cat' })
      .recompute([DATE]);
  const monthRow = () => tables.sum.find((r) => r.u_period_type === 'month' && r.u_shift_type === 'oncall');
  return { tables, recompute, monthRow };
}

/**
 * Each scenario: log three on-call days and recompute (the snapshot is taken at the rate then),
 * then move the rate and recompute again. `move` mutates the tables between the two recomputes.
 */
const SCENARIOS = [
  {
    id: 'S1', name: 'control: nothing changes', move: () => {},
    expected: '1500', rule: 'unchanged',
  },
  {
    id: 'S2', name: 'shift type deactivated, rate unchanged', move: (t) => { t.cat[1].active = false; },
    expected: '1500', rule: 'SP-75 approved: logged shifts keep their applicable rate after deactivation',
  },
  {
    id: 'S3', name: 'rate changed while active', move: (t) => { t.cat[1].rate = '600'; },
    expected: '600', rule: 'design: a rate change is re-snapshotted on the next recompute (TEST-CASES, pricing)',
  },
  {
    id: 'S4', name: 'shift type deactivated AND its rate changed', move: (t) => { t.cat[1].active = false; t.cat[1].rate = '600'; },
    expected: '1500', rule: 'SP-75 approved: deactivation must not change the amount already worked',
  },
  {
    id: 'S5', name: 'catalogue row deleted, snapshot on the old row intact', move: (t) => { t.cat.splice(1, 1); },
    expected: '1500', rule: 'SP-80: a deleted type keeps the snapshot on the row being replaced',
  },
  {
    id: 'S6', name: 'catalogue row deleted, old snapshot is NULL', move: (t) => {
      t.cat.splice(1, 1);
      t.sum.forEach((r) => { r.u_rate_snapshot = null; });
    },
    expected: 'not a silent 0', rule: 'Geetha SP-75 comment: missing snapshot must not be recorded as a real rate',
  },
  {
    id: 'S7', name: 'catalogue row deleted, old snapshot genuinely 0', move: (t) => {
      t.cat.splice(1, 1);
      t.sum.forEach((r) => { r.u_rate_snapshot = '0'; });
    },
    expected: '0', rule: 'a genuine zero rate stays zero',
  },
  {
    id: 'S8', name: 'catalogue rate is not a number', move: (t) => { t.cat[1].rate = 'abc'; },
    expected: 'finite amount or refusal', rule: 'corrupt catalogue value must not write NaN into payroll',
  },
];

function runScenario(s) {
  const t = { cat: baseCatalogue() };
  const inst = instance(t.cat);
  inst.recompute();
  s.move(inst.tables);
  inst.recompute();
  const row = inst.monthRow();
  return {
    rate: row ? String(row.u_rate_snapshot) : '(no row)',
    amount: row ? String(row.u_amount) : '(no row)',
    count: row ? String(row.u_count) : '(no row)',
  };
}

function verdict(s, observed) {
  if (s.id === 'S6') return observed.rate === 'null' || observed.rate === '0' ? 'DIVERGES: silent zero written' : 'matches';
  if (s.id === 'S8') return /NaN/.test(observed.amount) ? 'DIVERGES: NaN written to payroll' : 'matches';
  return observed.rate === s.expected ? 'matches' : 'DIVERGES';
}

const cols = ['id', 'scenario', 'approved_or_design_rule', 'expected_rate', 'observed_rate', 'observed_amount', 'observed_count', 'verdict'];
const esc = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

const rows = SCENARIOS.map((s) => {
  const o = runScenario(s);
  return [s.id, s.name, s.rule, s.expected, o.rate, o.amount, o.count, verdict(s, o)];
});

const out = [cols, ...rows].map((r) => r.map(esc).join(',')).join('\n') + '\n';
const dest = join(HERE, 'sample', 'scenario-results.csv');
mkdirSync(dirname(dest), { recursive: true });
writeFileSync(dest, out, 'utf8');
for (const r of rows) console.log(r.join(' | '));
console.log('\nwritten: ' + dest);
