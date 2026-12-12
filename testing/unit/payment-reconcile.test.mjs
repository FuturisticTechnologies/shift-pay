import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { reconcilePayments } from '../../tools/analyst/payment-reconcile.mjs';

const D = '2026-09-25';
const line = (ref, amount, worker = 'W1', date = D) => ({ pay_date: date, payment_ref: ref, worker_id: worker, amount });
const bank = (ref, amount, status = 'confirmed', date = D) => ({ pay_date: date, payment_ref: ref, status, amount });
const run = (file, bankRows) => reconcilePayments({ file, bank: bankRows });
const statusOf = (r, ref) => r.lines.filter((l) => l.payment_ref === ref).map((l) => l.status);

describe('line status', () => {
  test('one confirmation for the same amount is MATCHED', () => {
    const r = run([line('P1', '100.00')], [bank('P1', '100.00')]);
    assert.deepEqual(statusOf(r, 'P1'), ['MATCHED']);
    assert.equal(r.lines[0].bank_amount, '100.00');
  });

  test('a different confirmed amount is AMOUNT_MISMATCH', () => {
    assert.deepEqual(statusOf(run([line('P1', '100.00')], [bank('P1', '90.00')]), 'P1'), ['AMOUNT_MISMATCH']);
  });

  test('a failed payment is FAILED and a payment the bank never saw is MISSING_AT_BANK', () => {
    const r = run([line('P1', '100.00'), line('P2', '50.00')], [bank('P1', '100.00', 'failed')]);
    assert.deepEqual([statusOf(r, 'P1')[0], statusOf(r, 'P2')[0]], ['FAILED', 'MISSING_AT_BANK']);
  });

  test('two confirmations of one payment is DUPLICATE_AT_BANK', () => {
    const r = run([line('P1', '100.00')], [bank('P1', '100.00'), bank('P1', '100.00')]);
    assert.deepEqual(statusOf(r, 'P1'), ['DUPLICATE_AT_BANK']);
    assert.equal(r.lines[0].bank_amount, '200.00');
  });

  test('a payment listed twice in the file marks the second line DUPLICATE_IN_FILE', () => {
    const r = run([line('P1', '100.00'), line('P1', '100.00')], [bank('P1', '100.00')]);
    assert.deepEqual(statusOf(r, 'P1'), ['MATCHED', 'DUPLICATE_IN_FILE']);
  });

  test('a bank record with no file line is UNEXPECTED_AT_BANK', () => {
    const r = run([], [bank('P9', '30.00')]);
    assert.deepEqual([r.lines[0].status, r.lines[0].worker_id], ['UNEXPECTED_AT_BANK', '']);
  });

  test('the same reference on another pay date is a different payment', () => {
    const r = run([line('P1', '100.00')], [bank('P1', '100.00', 'confirmed', '2026-10-30')]);
    assert.deepEqual(r.lines.map((l) => [l.pay_date, l.status]), [[D, 'MISSING_AT_BANK'], ['2026-10-30', 'UNEXPECTED_AT_BANK']]);
  });
});

describe('date totals', () => {
  test('equal totals are flagged Y with nothing to explain', () => {
    const [d, all] = run([line('P1', '100.00'), line('P2', '50.00')], [bank('P1', '100.00'), bank('P2', '50.00')]).summary;
    assert.deepEqual([d.file_total, d.confirmed_total, d.difference, d.totals_equal, d.unexplained], ['150.00', '150.00', '0.00', 'Y', '0.00']);
    assert.equal(all.pay_date, 'ALL');
  });

  test('a missing payment explains a shortfall in the confirmed total', () => {
    const [d] = run([line('P1', '100.00'), line('P2', '50.00')], [bank('P1', '100.00')]).summary;
    assert.deepEqual([d.difference, d.missing_at_bank, d.unexplained, d.totals_equal], ['-50.00', '-50.00', '0.00', 'N']);
  });
});

describe('the difference is always fully explained', () => {
  test('every cause at once leaves nothing unexplained', () => {
    const { summary } = run(
      [line('P1', '100.00'), line('P2', '200.00'), line('P3', '300.00'), line('P4', '400.00'), line('P5', '500.00'), line('P5', '500.00')],
      [bank('P1', '90.00'), bank('P2', '200.00'), bank('P2', '200.00'), bank('P3', '300.00', 'failed'), bank('P5', '500.00'), bank('P8', '70.00')],
    );
    const [d] = summary;
    assert.equal(d.file_total, '2000.00');
    assert.equal(d.confirmed_total, '1060.00');
    assert.deepEqual(
      [d.amount_mismatch, d.duplicate_at_bank, d.failed, d.missing_at_bank, d.duplicate_in_file, d.unexpected_at_bank],
      ['-10.00', '200.00', '-300.00', '-400.00', '-500.00', '70.00'],
    );
    assert.equal(d.unexplained, '0.00');
  });

  test('a failed bank record is not part of the confirmed total', () => {
    const [d] = run([line('P1', '100.00')], [bank('P1', '100.00', 'failed')]).summary;
    assert.equal(d.confirmed_total, '0.00');
    assert.equal(d.unexplained, '0.00');
  });

  test('ALL adds up the pay dates', () => {
    const { summary } = run([line('P1', '100.00'), line('P2', '50.00', 'W2', '2026-10-30')], [bank('P1', '100.00'), bank('P2', '50.00', 'confirmed', '2026-10-30')]);
    assert.deepEqual(summary.map((s) => [s.pay_date, s.file_total]), [[D, '100.00'], ['2026-10-30', '50.00'], ['ALL', '150.00']]);
  });
});

describe('bad input', () => {
  test('a bank status that is neither confirmed nor failed', () => {
    assert.throws(() => run([], [bank('P1', '1.00', 'pending')]), /status "pending"/);
  });

  test('a blank payment reference', () => {
    assert.throws(() => run([line('', '1.00')], []), /payment_ref is blank/);
  });

  test('a pay date that is not a date', () => {
    assert.throws(() => run([line('P1', '1.00', 'W1', '25/09/2026')], []), /not a date/);
  });

  test('an amount with more than two places', () => {
    assert.throws(() => run([line('P1', '1.005')], []), /at most 2 places/);
  });
});

describe('the confirmed total', () => {
  test('counts confirmed records only, whatever the failed ones carry', () => {
    const [d] = run([line('P1', '100.00'), line('P2', '75.00')], [bank('P1', '100.00'), bank('P2', '75.00', 'failed')]).summary;
    assert.deepEqual([d.file_total, d.confirmed_total, d.failed, d.totals_equal], ['175.00', '100.00', '-75.00', 'N']);
  });
});
