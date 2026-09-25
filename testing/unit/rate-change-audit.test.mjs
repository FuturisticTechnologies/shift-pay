import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { auditChanges, mulRound, daysBetween } from '../../tools/analyst/rate-change-audit.mjs';

const CARDS = [
  { grade: 'A', effective_date: '2026-07-01', rate: '12.50' },
  { grade: 'B', effective_date: '2026-01-01', rate: '15.00' },
];

const change = (over) => ({
  change_id: 'C1', worker_id: 'W1', grade: 'A', effective_date: '2026-07-01', applied_from: '2026-07-01',
  old_rate: '12.00', new_rate: '12.50', hours_late: '', hours_at_new_rate: '160', ...over,
});
const audit = (changes, cards = CARDS) => auditChanges({ cards, changes }).rows;

describe('a change that matches the card', () => {
  test('has no flags and no impact', () => {
    const [r] = audit([change({})]);
    assert.equal(r.flags, '');
    assert.equal(r.total_impact, '0.00');
    assert.equal(r.card_rate, '12.50');
  });
});

describe('a rate that differs from the card', () => {
  test('is flagged and its impact is the difference over the hours paid at it', () => {
    const [r] = audit([change({ new_rate: '12.80' })]);
    assert.equal(r.flags, 'RATE_DIFFERS');
    assert.equal(r.rate_impact, '48.00'); // 0.30 x 160
  });

  test('a rate below the card is an underpayment', () => {
    const [r] = audit([change({ new_rate: '12.00', hours_at_new_rate: '10' })]);
    assert.equal(r.total_impact, '-5.00');
  });
});

describe('a change applied late', () => {
  test('is flagged with the days late and the underpayment on the old rate', () => {
    const [r] = audit([change({ applied_from: '2026-07-15', hours_late: '80' })]);
    assert.equal(r.flags, 'APPLIED_LATE');
    assert.equal(r.days_late, '14');
    assert.equal(r.late_impact, '-40.00'); // (12.00 - 12.50) x 80
  });

  test('a change never applied is NOT_APPLIED with no days late', () => {
    const [r] = audit([change({ applied_from: '', hours_late: '120', hours_at_new_rate: '' })]);
    assert.equal(r.flags, 'NOT_APPLIED');
    assert.equal(r.days_late, '');
    assert.equal(r.late_impact, '-60.00');
  });
});

describe('a change that cannot be audited', () => {
  test('a grade with no card is NO_CARD with no impact worked out', () => {
    const [r] = audit([change({ grade: 'Z', new_rate: '99.00' })]);
    assert.equal(r.flags, 'NO_CARD');
    assert.equal(r.card_rate, '');
    assert.equal(r.total_impact, '0.00');
  });
});

describe('arithmetic', () => {
  test('money times hours rounds half away from zero', () => {
    assert.equal(mulRound(1n, 50n), 1n); // 0.01 x 0.50 = 0.005 -> 0.01
    assert.equal(mulRound(-1n, 50n), -1n);
    assert.equal(mulRound(30n, 16000n), 4800n);
  });

  test('days between two dates', () => {
    assert.equal(daysBetween('2026-07-01', '2026-07-15'), 14);
  });
});

describe('both problems on one change', () => {
  test('the two impacts add up', () => {
    const [r] = audit([change({ new_rate: '12.80', applied_from: '2026-07-15', hours_late: '80' })]);
    assert.equal(r.flags, 'RATE_DIFFERS APPLIED_LATE');
    assert.equal(r.total_impact, '8.00'); // 48.00 - 40.00
  });
});

describe('summary by grade', () => {
  test('overpayments and underpayments are kept apart before they are netted', () => {
    const { summary } = auditChanges({
      cards: CARDS,
      changes: [
        change({ change_id: 'C1', new_rate: '12.80' }),
        change({ change_id: 'C2', applied_from: '2026-07-15', hours_late: '80' }),
        change({ change_id: 'C3' }),
      ],
    });
    assert.deepEqual(summary, [{ grade: 'A', changes: 3, flagged: 2, overpaid: '48.00', underpaid: '-40.00', net: '8.00' }]);
  });
});

describe('bad input', () => {
  test('a date that is not a date stops the run', () => {
    assert.throws(() => audit([change({ effective_date: '2026-13-40' })]), /not a date/);
  });

  test('hours with more than two places stop the run', () => {
    assert.throws(() => audit([change({ hours_at_new_rate: '1.234' })]), /at most 2 places/);
  });
});

describe('which card is in force', () => {
  test('the latest entry on or before the effective date is used, not the first', () => {
    const cards = [
      { grade: 'A', effective_date: '2026-01-01', rate: '12.00' },
      { grade: 'A', effective_date: '2026-07-01', rate: '12.50' },
    ];
    const [r] = audit([change({ effective_date: '2026-08-01', applied_from: '2026-08-01' })], cards);
    assert.equal(r.card_rate, '12.50');
    assert.equal(r.flags, '');
  });

  test('a card that starts after the change does not apply to it', () => {
    const [r] = audit([change({ effective_date: '2026-06-30', applied_from: '2026-06-30' })]);
    assert.equal(r.flags, 'NO_CARD');
  });
});
