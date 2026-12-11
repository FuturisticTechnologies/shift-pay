/**
 * SP-86 reconciliation: run the real Reporting and Manager Approval server scripts on the same August
 * data and check that the report's totals equal the widget's totals, per reportee and for the team.
 *
 *   node analytics/SP-86-reconcile-report/reconcile.mjs
 *
 * Output: analytics/SP-86-reconcile-report/sample/reconciliation.csv, and a summary on stdout.
 * Exit: 0 when every comparison agrees, 1 when any does not.
 *
 * The oracle is computed from the seed rows directly (summary month rows only), so the check does not
 * trust either widget's arithmetic. Nothing here contacts the instance.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
import { loadScriptInclude } from '../../testing/unit/load-script-include.mjs';
import { fakeGlide } from '../../testing/unit/fake-glide.mjs';
import { runManagerServer, TABLES } from '../../testing/unit/load-manager-server.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const REPORT_WIDGET = path.join(ROOT, 'Reporting UI Widget', 'widget.server-script.js');

export const YEAR = 2026;
export const MONTH = 7; // August, 0-indexed (the widgets' convention)
const MANAGER = 'manager-1';

export const REPORTEES = [
  { sys_id: 'r-asha', name: 'Asha' },
  { sys_id: 'r-ben', name: 'Ben' },
  { sys_id: 'r-chen', name: 'Chen' },
  { sys_id: 'r-dara', name: 'Dara' },
];

export const CATALOGUE = [
  { sys_id: 'day', name: 'Day shift', active: true, rate: '500', currency: 'INR', oc_role: 'none',
    allow_weekday: true, allow_weekend_holiday: false, day_category: 'regular', color_hex: '#3b82f6' },
  { sys_id: 'oncall', name: 'On call', active: true, rate: '1500', currency: 'INR', oc_role: 'none',
    allow_weekday: false, allow_weekend_holiday: true, day_category: 'regular', color_hex: '#ef4444' },
  // Deactivated after logging: SP-75 says it must still be paid and reported at 800.
  { sys_id: 'legacy', name: 'Retired early', active: false, rate: '800', currency: 'INR', oc_role: 'none',
    allow_weekday: true, allow_weekend_holiday: false, day_category: 'regular', color_hex: '#22c55e' },
];

// [reportee, shift, count, amount]. Amounts are count x rate snapshot, in INR.
const MONTH_ROWS = [
  ['r-asha', 'day', 12, 6000],
  ['r-asha', 'oncall', 3, 4500],
  ['r-ben', 'day', 10, 5000],
  ['r-chen', 'day', 8, 4000],
  ['r-chen', 'oncall', 5, 7500],
  ['r-chen', 'legacy', 2, 1600],
  ['r-dara', 'oncall', 1, 1500],
];

/** Each month row is split across two week rows. A widget that sums every period double-counts. */
export function buildSeed() {
  const sum = [];
  const sumOf = (user, period, shift, count, amount, start) => {
    const rate = count ? amount / count : 0;
    sum.push({
      sys_id: `${period[0]}-${user}-${shift}-${start}`,
      u_user: user,
      u_period_type: period,
      u_period_start: start,
      u_year: String(YEAR),
      u_month: String(MONTH + 1),
      u_shift_type: shift,
      u_count: String(count),
      u_rate_snapshot: String(rate),
      u_amount: String(amount),
      u_currency: 'INR',
    });
  };
  for (const [user, shift, count, amount] of MONTH_ROWS) {
    sumOf(user, 'month', shift, count, amount, '2026-08-01');
    const w1 = Math.floor(count / 2);
    const w2 = count - w1;
    const rate = count ? amount / count : 0;
    sumOf(user, 'week', shift, w1, w1 * rate, '2026-08-01');
    sumOf(user, 'week', shift, w2, w2 * rate, '2026-08-08');
  }
  const lock = REPORTEES.map((r) => ({
    sys_id: `lock-${r.sys_id}`, u_user: r.sys_id, u_year: String(YEAR), u_month: String(MONTH + 1),
    status: 'submitted', u_submitted_on: '2026-09-01 10:00:00',
  }));
  const sysUsers = REPORTEES.map((r) => ({
    sys_id: r.sys_id, name: r.name, manager: MANAGER, active: 'true', employee_number: '', title: '',
  }));
  return { sum, cat: CATALOGUE.map((r) => ({ ...r })), lock, sys_user: sysUsers };
}

/** Run the Reporting widget server script over the whole org, for the single month. */
export function runReportingServer(seed) {
  const tables = {
    [TABLES.sum]: clone(seed.sum),
    [TABLES.cat]: clone(seed.cat),
    [TABLES.lock]: clone(seed.lock),
    [TABLES.day]: [],
    [TABLES.ent]: [],
    [TABLES.audit]: [],
    sys_user: clone(seed.sys_user),
  };
  const errors = [];
  const gs = {
    getUserID: () => MANAGER,
    hasRole: () => true,           // the org scope is the one this check needs
    getProperty: (_n, fb) => fb,
    info: () => {}, warn: () => {},
    addErrorMessage: (m) => errors.push(m),
    addInfoMessage: () => {},
  };
  class GlideDateTime {
    getYearLocalTime() { return String(YEAR); }
    getMonthLocalTime() { return String(MONTH + 1); }
    getDayOfMonthLocalTime() { return '1'; }
    toString() { return `${YEAR}-08-01 00:00:00`; }
  }
  const sandbox = loadScriptInclude(['ShiftPayCalendarRules', 'ShiftPayEntitlements', 'ShiftPayMoney'], {
    gs, GlideRecord: fakeGlide(tables), GlideDateTime,
  });
  sandbox.options = {};
  sandbox.input = { scope: 'org', year: YEAR, month: MONTH, months: 1 };
  sandbox.data = {};
  vm.runInContext(fs.readFileSync(REPORT_WIDGET, 'utf8'), sandbox, { filename: REPORT_WIDGET });
  return { data: sandbox.data, errors };
}

/** Run the Manager Approval widget for the same month, as the manager who owns the four reportees. */
export function runManager(seed) {
  return runManagerServer({ input: { year: YEAR, month: MONTH }, user: MANAGER, seed });
}

/** Oracle: month rows only, summed per reportee and per currency, straight from the seed. */
export function oracle(seed) {
  const byUser = {};
  for (const r of seed.sum) {
    if (r.u_period_type !== 'month') continue;
    const u = byUser[r.u_user] || (byUser[r.u_user] = { amounts: {}, shifts: 0 });
    u.amounts[r.u_currency] = (u.amounts[r.u_currency] || 0) + Number(r.u_amount);
    u.shifts += Number(r.u_count);
  }
  return byUser;
}

/** Everything a naive all-periods sum would give: the SP-46 failure mode, shown on purpose. */
export function naiveAllPeriods(seed) {
  const amounts = {};
  let shifts = 0;
  for (const r of seed.sum) {
    amounts[r.u_currency] = (amounts[r.u_currency] || 0) + Number(r.u_amount);
    shifts += Number(r.u_count);
  }
  return { amounts, shifts };
}

const listToMap = (list) => {
  const m = {};
  for (const x of list || []) m[x.currency] = (m[x.currency] || 0) + Number(x.amount);
  return m;
};
const fmt = (m) => Object.keys(m).sort().map((c) => `${c} ${round(m[c])}`).join('; ') || '(none)';
const round = (n) => Math.round(n * 100) / 100;
const sameMoney = (a, b) => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => Math.abs((a[k] || 0) - (b[k] || 0)) < 0.005);
};

/** Compare the two widgets with each other and with the oracle. */
export function reconcile(seed = buildSeed()) {
  const mgr = runManager(seed);
  const rep = runReportingServer(seed);
  const truth = oracle(seed);
  const naive = naiveAllPeriods(seed);

  const mgrRows = Object.fromEntries((mgr.data.rows || []).map((r) => [r.userId, r]));
  const repRows = Object.fromEntries((rep.data.team || []).map((r) => [r.userId, r]));

  const perReportee = REPORTEES.map((r) => {
    const m = mgrRows[r.sys_id];
    const p = repRows[r.sys_id];
    const mgrMoney = m ? listToMap(m.totalAmounts) : {};
    const repMoney = p ? listToMap(p.amounts) : {};
    const oracleMoney = (truth[r.sys_id] || { amounts: {} }).amounts;
    const oracleShifts = (truth[r.sys_id] || { shifts: 0 }).shifts;
    const mgrShifts = m ? m.totalShifts : null;
    const repShifts = p ? p.shifts : null;
    return {
      reportee: r.name,
      mgrMoney, repMoney, oracleMoney,
      mgrShifts, repShifts, oracleShifts,
      moneyAgrees: sameMoney(mgrMoney, repMoney) && sameMoney(repMoney, oracleMoney),
      shiftsAgree: mgrShifts === repShifts && repShifts === oracleShifts,
    };
  });

  const teamMgr = (mgr.data.rows || []).reduce((acc, r) => addMoney(acc, listToMap(r.totalAmounts)), {});
  const teamRep = listToMap(rep.data.totals && rep.data.totals.amounts);
  const teamOracle = Object.values(truth).reduce((acc, u) => addMoney(acc, u.amounts), {});
  const teamShifts = { mgr: (mgr.data.rows || []).reduce((s, r) => s + r.totalShifts, 0),
    rep: rep.data.totals ? rep.data.totals.shifts : null,
    oracle: Object.values(truth).reduce((s, u) => s + u.shifts, 0) };

  return {
    perReportee,
    team: {
      mgrMoney: teamMgr, repMoney: teamRep, oracleMoney: teamOracle,
      moneyAgrees: sameMoney(teamMgr, teamRep) && sameMoney(teamRep, teamOracle),
      shifts: teamShifts,
      shiftsAgree: teamShifts.mgr === teamShifts.rep && teamShifts.rep === teamShifts.oracle,
    },
    reportMixed: !!rep.data.mixedCurrency,
    reportErrors: rep.errors,
    managerErrors: mgr.errors,
    naive,
  };
}

function addMoney(acc, m) {
  for (const k of Object.keys(m)) acc[k] = (acc[k] || 0) + m[k];
  return acc;
}

function clone(rows) {
  return rows.map((r) => ({ ...r }));
}

/** CLI: write the CSV and print the summary. */
function main() {
  const r = reconcile();
  const cols = ['reportee', 'manager_total', 'report_total', 'oracle_total', 'manager_shifts', 'report_shifts',
    'oracle_shifts', 'verdict'];
  const esc = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const lines = [cols.join(',')];
  for (const p of r.perReportee) {
    const verdict = p.moneyAgrees && p.shiftsAgree ? 'agrees' : 'DISAGREES';
    lines.push([p.reportee, fmt(p.mgrMoney), fmt(p.repMoney), fmt(p.oracleMoney),
      p.mgrShifts, p.repShifts, p.oracleShifts, verdict].map(esc).join(','));
  }
  const t = r.team;
  lines.push(['TEAM', fmt(t.mgrMoney), fmt(t.repMoney), fmt(t.oracleMoney),
    t.shifts.mgr, t.shifts.rep, t.shifts.oracle, t.moneyAgrees && t.shiftsAgree ? 'agrees' : 'DISAGREES']
    .map(esc).join(','));
  lines.push(['NAIVE all periods (wrong, shown for contrast)', '', '', fmt(r.naive.amounts), '', '',
    r.naive.shifts, 'double-counts'].map(esc).join(','));

  const dest = path.join(HERE, 'sample', 'reconciliation.csv');
  mkdirSync(path.dirname(dest), { recursive: true });
  writeFileSync(dest, lines.join('\n') + '\n', 'utf8');

  for (const l of lines) console.log(l);
  console.log(`\nreport mixed-currency: ${r.reportMixed}`);
  if (r.reportErrors.length || r.managerErrors.length) {
    console.log('errors:', r.reportErrors, r.managerErrors);
  }
  console.log('written: ' + dest);
  const ok = r.team.moneyAgrees && r.team.shiftsAgree && r.perReportee.every((p) => p.moneyAgrees && p.shiftsAgree);
  process.exit(ok ? 0 : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
