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
