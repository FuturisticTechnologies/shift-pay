import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildApprovalReport, managerShares, parseStamp, hoursText, median,
} from '../../tools/analyst/approval-turnaround.mjs';

let n = 0;
// Submitted Tue 2026-09-08 09:00 (week of Mon 2026-09-07) unless given.
const sheet = (manager, status, actioned = '', submitted = '2026-09-08 09:00', hours = '40') =>
  ({ timesheet_id: `T${++n}`, employee_id: `E${n}`, manager_id: manager, export_id: 'X1', submitted_on: submitted,
    actioned_on: actioned, status, hours });

const approved = (manager, actioned, submitted, hours) => sheet(manager, 'approved', actioned, submitted, hours);

// One export with a cut-off far enough away that these tests, which are about turnaround, never reach it.
const FAR = [{ export_id: 'X1', export_date: '2026-12-31', cut_off: '2026-12-30 17:00' }];
const run = (timesheets) => buildApprovalReport({ timesheets, cutOffs: FAR });

describe('time stamps', () => {
  test('a date and a 24 hour time are read; a space or a T may separate them', () => {
    assert.equal(parseStamp('2026-09-08 09:00', 'x').date, '2026-09-08');
    assert.equal(parseStamp('2026-09-08T09:00', 'x').minutes - parseStamp('2026-09-08 08:00', 'x').minutes, 60);
  });

  test('a bad format, a bad time and a day in no month are refused', () => {
    assert.throws(() => parseStamp('08/09/2026 09:00', 'x'), /not a time as/);
    assert.throws(() => parseStamp('2026-09-08 24:00', 'x'), /not a time as/);
    assert.throws(() => parseStamp('2026-09-08', 'x'), /not a time as/);
    assert.throws(() => parseStamp('2026-02-30 09:00', 'x'), /not a real date/);
  });

  test('hours are shown to two places, half up', () => {
    assert.equal(hoursText(90), '1.50');
    assert.equal(hoursText(20), '0.33');
    assert.equal(hoursText(40), '0.67');
    assert.equal(hoursText(0), '0.00');
  });

  test('the median of an even count is the mean of the middle two', () => {
    assert.deepEqual(median([60, 600, 120]), { num: 120, den: 1 });
    assert.deepEqual(median([60, 120, 600, 1200]), { num: 720, den: 2 });
  });
});

describe('turnaround by manager and week', () => {
  test('time from submission to approval is measured in hours', () => {
    const r = run([approved('M1', '2026-09-09 09:00')]);
    assert.deepEqual(r.weeks, [{
      manager_id: 'M1', week_start: '2026-09-07', submitted: 1, approved: 1, rejected: 0, pending: 0,
      average_hours: '24.00', median_hours: '24.00', longest_hours: '24.00',
      after_cut_off: 0, hours_affected: '0.00',
    }]);
  });

  test('average, median and longest are separate measures', () => {
    // 2h, 4h and 24h: average 10, median 4, longest 24.
    const r = run([
      approved('M1', '2026-09-08 11:00'), approved('M1', '2026-09-08 13:00'), approved('M1', '2026-09-09 09:00'),
    ]);
    const w = r.weeks[0];
    assert.deepEqual([w.average_hours, w.median_hours, w.longest_hours], ['10.00', '4.00', '24.00']);
  });

  test('the average is rounded half up to two places', () => {
    // 20, 20 and 21 minutes: 61 / 3 = 20.333 min = 0.339 h.
    const r = run([
      approved('M1', '2026-09-08 09:20'), approved('M1', '2026-09-08 09:20'), approved('M1', '2026-09-08 09:21'),
    ]);
    assert.equal(r.weeks[0].average_hours, '0.34');
  });

  test('the week is the one the timesheet was submitted in, not the one it was approved in', () => {
    const r = run([approved('M1', '2026-09-15 10:00', '2026-09-11 17:00')]);
    assert.equal(r.weeks[0].week_start, '2026-09-07');
  });

  test('a Sunday submission belongs to the week that began on the Monday before it', () => {
    const r = run([approved('M1', '2026-09-14 09:00', '2026-09-13 20:00')]);
    assert.equal(r.weeks[0].week_start, '2026-09-07');
  });

  test('a different manager or week is a separate row', () => {
    const r = run([
      approved('M1', '2026-09-09 09:00'), approved('M2', '2026-09-09 09:00'),
      approved('M1', '2026-09-16 09:00', '2026-09-15 09:00'),
    ]);
    assert.deepEqual(r.weeks.map((w) => `${w.manager_id} ${w.week_start}`),
      ['M1 2026-09-07', 'M1 2026-09-14', 'M2 2026-09-07']);
  });

  test('a rejection and a pending timesheet are counted but never measured', () => {
    const r = run([
      approved('M1', '2026-09-08 11:00'), sheet('M1', 'rejected', '2026-09-30 09:00'), sheet('M1', 'submitted'),
    ]);
    const w = r.weeks[0];
    assert.deepEqual([w.submitted, w.approved, w.rejected, w.pending], [3, 1, 1, 1]);
    assert.equal(w.average_hours, '2.00');
  });

  test('a week with nothing approved has blank measures, not zero', () => {
    const r = run([sheet('M1', 'submitted'), sheet('M1', 'rejected', '2026-09-09 09:00')]);
    const w = r.weeks[0];
    assert.deepEqual([w.average_hours, w.median_hours, w.longest_hours], ['', '', '']);
  });

  test('approval in the same minute as submission is a turnaround of zero', () => {
    const r = run([approved('M1', '2026-09-08 09:00')]);
    assert.equal(r.weeks[0].longest_hours, '0.00');
  });
});

describe('input checks', () => {
  test('an unknown status stops the run rather than counting as approved', () => {
    assert.throws(() => run([sheet('M1', 'auto-approved', '2026-09-09 09:00')]), /status "auto-approved"/);
  });

  test('a timesheet actioned before it was submitted stops the run', () => {
    assert.throws(() => run([approved('M1', '2026-09-08 08:59')]), /actioned before it was submitted/);
  });

  test('an approved timesheet needs an actioned_on and a submitted one must not have one', () => {
    assert.throws(() => run([sheet('M1', 'approved', '')]), /has no actioned_on/);
    assert.throws(() => run([sheet('M1', 'submitted', '2026-09-09 09:00')]), /has an actioned_on/);
  });

  test('a blank manager, a repeated id and negative hours are refused', () => {
    assert.throws(() => run([approved('', '2026-09-09 09:00')]), /manager_id is blank/);
    const a = approved('M1', '2026-09-09 09:00');
    assert.throws(() => run([a, { ...a }]), /appears twice/);
    assert.throws(() => run([approved('M1', '2026-09-09 09:00', undefined, '-1')]), /negative/);
  });
});

// Cut-off Fri 2026-09-11 17:00 for export X1; export on Mon 2026-09-14.
describe('cut-off', () => {
  const CUTS = [
    { export_id: 'X1', export_date: '2026-09-14', cut_off: '2026-09-11 17:00' },
    { export_id: 'X2', export_date: '2026-09-28', cut_off: '2026-09-25 17:00' },
  ];
  const withExport = (s, exportId) => ({ ...s, export_id: exportId });
  const cut = (timesheets, asOf) => buildApprovalReport({ timesheets, cutOffs: CUTS, asOf });
  const standing = (r) => r.detail.map((d) => d.standing);

  test('an approval after the cut-off is LATE and says by how many hours', () => {
    const r = cut([approved('M1', '2026-09-12 09:30', '2026-09-08 09:00', '37.50')]);
    assert.deepEqual(standing(r), ['LATE']);
    assert.equal(r.detail[0].hours_after_cut_off, '16.50');
  });

  test('an approval before the cut-off is ON_TIME', () => {
    assert.deepEqual(standing(cut([approved('M1', '2026-09-11 16:59', '2026-09-08 09:00')])), ['ON_TIME']);
  });

  test('an approval at exactly the cut-off is on time; one minute later is late', () => {
    const r = cut([
      approved('M1', '2026-09-11 17:00', '2026-09-08 09:00'),
      approved('M1', '2026-09-11 17:01', '2026-09-08 09:00'),
    ]);
    assert.deepEqual(r.detail.map((d) => d.standing).sort(), ['LATE', 'ON_TIME']);
    assert.deepEqual(r.detail.filter((d) => d.standing === 'LATE').map((d) => d.actioned_on), ['2026-09-11 17:01']);
  });

  test('each timesheet is held to the cut-off of its own export', () => {
    // Approved Mon 14 Sep: after X1's cut-off, well before X2's.
    const r = cut([
      withExport(approved('M1', '2026-09-14 10:00', '2026-09-08 09:00'), 'X1'),
      withExport(approved('M1', '2026-09-14 10:00', '2026-09-08 09:00'), 'X2'),
    ]);
    assert.deepEqual(r.detail.map((d) => [d.export_id, d.standing]), [['X1', 'LATE'], ['X2', 'ON_TIME']]);
  });

  test('hours affected are the timesheet hours of the late approvals, not the lateness', () => {
    const r = cut([
      approved('M1', '2026-09-12 09:00', '2026-09-08 09:00', '40'),
      approved('M1', '2026-09-13 09:00', '2026-09-09 09:00', '37.5'),
      approved('M1', '2026-09-10 09:00', '2026-09-08 09:00', '38'),
    ]);
    assert.equal(r.weeks[0].after_cut_off, 2);
    assert.equal(r.weeks[0].hours_affected, '77.50');
    assert.equal(r.exports[0].hours_affected, '77.50');
  });

  test('a rejection is never late, whenever it was actioned', () => {
    const r = cut([withExport(sheet('M1', 'rejected', '2026-09-20 09:00'), 'X1')]);
    assert.deepEqual(standing(r), ['REJECTED']);
    assert.equal(r.weeks[0].hours_affected, '0.00');
  });

  test('a timesheet still waiting is only past the cut-off when --as-of says time has passed it', () => {
    const waiting = () => [withExport(sheet('M1', 'submitted', '', '2026-09-08 09:00', '40'), 'X1')];
    assert.deepEqual(standing(cut(waiting())), ['PENDING']);
    assert.deepEqual(standing(cut(waiting(), '2026-09-11 17:00')), ['PENDING']);
    assert.deepEqual(standing(cut(waiting(), '2026-09-11 17:01')), ['PENDING_PAST_CUT_OFF']);
    assert.equal(cut(waiting(), '2026-09-12 09:00').weeks[0].hours_affected, '40.00');
    assert.equal(cut(waiting()).weeks[0].hours_affected, '0.00');
  });

  test('the manager summary has one row per manager and export with the counts', () => {
    const r = cut([
      approved('M1', '2026-09-10 09:00', '2026-09-08 09:00', '40'),
      approved('M1', '2026-09-12 09:00', '2026-09-08 09:00', '30'),
      sheet('M1', 'rejected', '2026-09-10 09:00'),
      sheet('M1', 'submitted', '', '2026-09-08 09:00', '20'),
      approved('M2', '2026-09-10 09:00', '2026-09-08 09:00', '40'),
    ].map((s) => withExport(s, 'X1')), '2026-09-13 09:00');
    assert.deepEqual(r.exports, [
      { manager_id: 'M1', export_id: 'X1', export_date: '2026-09-14', timesheets: 4, approved_on_time: 1,
        approved_late: 1, pending_past_cut_off: 1, pending: 0, rejected: 1, hours_affected: '50.00' },
      { manager_id: 'M2', export_id: 'X1', export_date: '2026-09-14', timesheets: 1, approved_on_time: 1,
        approved_late: 0, pending_past_cut_off: 0, pending: 0, rejected: 0, hours_affected: '0.00' },
    ]);
  });

  test('the detail rows carry the evidence: times, cut-off, turnaround and hours', () => {
    const r = cut([approved('M1', '2026-09-12 09:30', '2026-09-08 09:00', '37.5')]);
    assert.deepEqual(r.detail[0], {
      manager_id: 'M1', export_id: 'X1', export_date: '2026-09-14', timesheet_id: r.detail[0].timesheet_id,
      employee_id: r.detail[0].employee_id, submitted_on: '2026-09-08 09:00', actioned_on: '2026-09-12 09:30',
      cut_off: '2026-09-11 17:00', status: 'approved', standing: 'LATE', turnaround_hours: '96.50',
      hours_after_cut_off: '16.50', timesheet_hours: '37.50',
    });
  });

  test('a timesheet for an export that is not in the cut-offs stops the run', () => {
    assert.throws(() => cut([withExport(approved('M1', '2026-09-10 09:00'), 'X9')]), /export_id "X9" is not in cut-offs/);
  });

  test('a bad cut-off row stops the run', () => {
    const t = [approved('M1', '2026-09-10 09:00')].map((s) => withExport(s, 'X1'));
    const bad = (row) => () => buildApprovalReport({ timesheets: t, cutOffs: [row] });
    assert.throws(bad({ export_id: 'X1', export_date: '2026-09-14', cut_off: '2026-09-15 09:00' }), /cut-off is after the export date/);
    assert.throws(bad({ export_id: 'X1', export_date: '2026-09-14', cut_off: '14/09/2026' }), /not a time as/);
    assert.throws(bad({ export_id: '', export_date: '2026-09-14', cut_off: '2026-09-11 17:00' }), /export_id is blank/);
    assert.throws(() => buildApprovalReport({ timesheets: t, cutOffs: [CUTS[0], CUTS[0]] }), /appears twice/);
  });

  test('a bad --as-of stops the run', () => {
    assert.throws(() => cut([withExport(approved('M1', '2026-09-10 09:00'), 'X1')], 'yesterday'), /--as-of/);
  });

  test('a timesheet with no export_id is refused', () => {
    assert.throws(() => cut([withExport(approved('M1', '2026-09-10 09:00'), '')]), /export_id is blank/);
  });
});

describe('sharing with managers', () => {
  const CUTS = [
    { export_id: 'X1', export_date: '2026-09-14', cut_off: '2026-09-11 17:00' },
    { export_id: 'X2', export_date: '2026-09-28', cut_off: '2026-09-25 17:00' },
  ];
  const withExport = (s, exportId) => ({ ...s, export_id: exportId });
  const detailOf = (timesheets, asOf = '2026-09-13 09:00') =>
    buildApprovalReport({ timesheets, cutOffs: CUTS, asOf }).detail;

  const mixed = () => [
    withExport(approved('M1', '2026-09-10 09:00', '2026-09-08 09:00'), 'X1'),
    withExport(approved('M1', '2026-09-12 09:00', '2026-09-08 09:00'), 'X1'),
    withExport(sheet('M1', 'submitted', '', '2026-09-08 09:00'), 'X1'),
    withExport(approved('M1', '2026-09-20 09:00', '2026-09-15 09:00'), 'X2'),
    withExport(approved('M2', '2026-09-12 09:00', '2026-09-08 09:00'), 'X1'),
  ];

  test('each manager gets a file of their own timesheets and no one else\'s', () => {
    const shares = managerShares({ detail: detailOf(mixed()) });
    assert.deepEqual(shares.map((s) => [s.manager_id, s.file, s.rows.length]),
      [['M1', 'manager-M1.csv', 4], ['M2', 'manager-M2.csv', 1]]);
    for (const s of shares) assert.ok(s.rows.every((r) => r.manager_id === s.manager_id));
  });

  test('timesheets that need action come first: past the cut-off, waiting, late, rejected, on time', () => {
    const rows = managerShares({ detail: detailOf(mixed()), exportId: 'X1' })[0].rows;
    assert.deepEqual(rows.map((r) => r.standing), ['PENDING_PAST_CUT_OFF', 'LATE', 'ON_TIME']);
  });

  test('an export id limits the files to the timesheets meant for that export', () => {
    const shares = managerShares({ detail: detailOf(mixed()), exportId: 'X2' });
    assert.deepEqual(shares.map((s) => [s.manager_id, s.rows.length]), [['M1', 1]]);
  });

  test('an export no timesheet is meant for gives no files', () => {
    assert.deepEqual(managerShares({ detail: detailOf(mixed()), exportId: 'X9' }), []);
  });

  test('a manager id that could climb out of the folder is refused', () => {
    const detail = detailOf([withExport(approved('..\\evil', '2026-09-10 09:00'), 'X1')]);
    assert.throws(() => managerShares({ detail }), /cannot be used in a file name/);
    const slash = detailOf([withExport(approved('a/b', '2026-09-10 09:00'), 'X1')]);
    assert.throws(() => managerShares({ detail: slash }), /cannot be used in a file name/);
  });

  test('a manager id of letters, digits, dot, underscore and hyphen is accepted', () => {
    const detail = detailOf([withExport(approved('mgr.01_a-b', '2026-09-10 09:00'), 'X1')]);
    assert.equal(managerShares({ detail })[0].file, 'manager-mgr.01_a-b.csv');
  });
});
