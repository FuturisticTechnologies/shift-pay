import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildSwapReport, checkRequest } from '../../tools/analyst/swap-requests.mjs';

let n = 0;
// Raised Mon 2026-09-07 at 08:00 unless overridden.
const req = (over = {}) => ({
  request_id: `Q${++n}`, request_type: 'swap', site: 'LDN', raised_on: '2026-09-07 08:00', status: 'approved',
  decided_on: '2026-09-07 10:00', paid_hours_before: '16.00', paid_hours_after: '16.00', ...over,
});
const pending = (over = {}) => req({ status: 'pending', decided_on: '', paid_hours_before: '', paid_hours_after: '', ...over });
const rejected = (over = {}) => req({ status: 'rejected', paid_hours_before: '', paid_hours_after: '', ...over });
const report = (requests) => buildSwapReport({ requests });

describe('volume by site and week', () => {
  test('raised is split into approved, rejected and pending', () => {
    const { weekly } = report([req(), req(), rejected(), pending()]);
    assert.deepEqual(weekly, [
      { site: 'LDN', week_start: '2026-09-07', request_type: 'swap', raised: 4, approved: 2, rejected: 1, pending: 1 },
    ]);
  });

  test('swaps and covers, sites and weeks are separate rows', () => {
    const { weekly } = report([
      req(), req({ request_type: 'cover' }), req({ site: 'MAN' }), req({ raised_on: '2026-09-15 08:00', decided_on: '2026-09-15 09:00' }),
    ]);
    assert.equal(weekly.length, 4);
    assert.deepEqual(weekly.map((w) => w.week_start), ['2026-09-07', '2026-09-07', '2026-09-14', '2026-09-07']);
  });
});

describe('time to decision', () => {
  test('average, median and longest are in hours', () => {
    const { decisions } = report([
      req({ decided_on: '2026-09-07 09:00' }), req({ decided_on: '2026-09-07 10:00' }), rejected({ decided_on: '2026-09-07 14:00' }),
    ]);
    assert.deepEqual(decisions[0], {
      site: 'LDN', request_type: 'swap', decided: 3, average_hours: '3.00', median_hours: '2.00', longest_hours: '6.00',
    });
  });

  test('a pending request is not part of the average', () => {
    const { decisions } = report([req({ decided_on: '2026-09-07 09:00' }), pending()]);
    assert.equal(decisions[0].decided, 1);
    assert.equal(decisions[0].average_hours, '1.00');
  });

  test('a site with only pending requests has a blank decision time, not zero', () => {
    const { decisions } = report([pending()]);
    assert.equal(decisions[0].decided, 0);
    assert.equal(decisions[0].average_hours, '');
  });

  test('the ALL rows come last and cover every site', () => {
    const { decisions } = report([req({ decided_on: '2026-09-07 09:00' }), req({ site: 'MAN', decided_on: '2026-09-07 11:00' })]);
    assert.deepEqual(decisions.map((d) => d.site), ['LDN', 'MAN', 'ALL']);
    assert.equal(decisions[2].average_hours, '2.00');
  });
});

describe('paid hours', () => {
  test('counts the approved requests whose hours changed and nets the change', () => {
    const { paid } = report([
      req(), req({ paid_hours_after: '15.50' }), req({ paid_hours_after: '17.00' }), rejected(),
    ]);
    assert.deepEqual(paid, [{ request_type: 'swap', approved: 3, changed_paid_hours: 2, net_paid_hours_change: '0.50' }]);
  });
});

describe('checkRequest', () => {
  test('a decision before the request was raised is an error', () => {
    assert.throws(() => checkRequest(req({ decided_on: '2026-09-07 07:00' })), /decided_on is before raised_on/);
  });
});

describe('bad input', () => {
  test('a status the tool does not know', () => {
    assert.throws(() => report([req({ status: 'withdrawn' })]), /status "withdrawn"/);
  });

  test('a decided request with no decision time', () => {
    assert.throws(() => report([rejected({ decided_on: '' })]), /decided_on is blank/);
  });

  test('a pending request that already has a decision time', () => {
    assert.throws(() => report([pending({ decided_on: '2026-09-07 10:00' })]), /pending request has a decided_on/);
  });

  test('an approved request without its paid hours', () => {
    assert.throws(() => report([req({ paid_hours_after: '' })]), /needs paid_hours_before and paid_hours_after/);
  });

  test('a time that is not a date and time', () => {
    assert.throws(() => report([req({ raised_on: '7 Sep 08:00' })]), /raised_on "7 Sep 08:00"/);
  });
});

describe('median with an even count', () => {
  test('is the mean of the two middle decisions, half minutes included', () => {
    // 60 and 61 minutes: the median is 60.5 minutes = 1.0083 hours = 1.01.
    const { decisions } = report([req({ decided_on: '2026-09-07 09:00' }), req({ decided_on: '2026-09-07 09:01' })]);
    assert.equal(decisions[0].median_hours, '1.01');
  });

  test('four decisions of 1, 2, 3 and 10 hours have a median of 2.50', () => {
    const { decisions } = report([
      req({ decided_on: '2026-09-07 09:00' }), req({ decided_on: '2026-09-07 10:00' }),
      req({ decided_on: '2026-09-07 11:00' }), req({ decided_on: '2026-09-07 18:00' }),
    ]);
    assert.equal(decisions[0].median_hours, '2.50');
    assert.equal(decisions[0].average_hours, '4.00');
  });
});
