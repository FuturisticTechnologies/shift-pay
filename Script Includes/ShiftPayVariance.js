var ShiftPayVariance = Class.create();

/**
 * ShiftPayVariance
 * ================
 * Month-on-month payroll variance (SP-134): each employee's current month total
 * compared with their recent average, flagging unusual increases and decreases.
 *
 * READ-ONLY. This class takes rows that the caller has already read from the
 * summary table. It never writes, never queries a table and never reads the
 * day table.
 *
 * THE TWO MONEY RULES (the same ones the other payroll reports follow):
 *   1. Money comes from the summary snapshot (u_amount, frozen at compute time).
 *      Live catalogue rates are never consulted.
 *   2. Only month rows are money. Every row whose u_period_type is not 'month'
 *      is skipped and counted in skippedNonMonth, because week rows are clipped
 *      to the month at its edges and would double-count.
 * BR-X6 also applies: totals are kept per currency. Amounts in different
 * currencies are never added, never converted, and an amount with no currency
 * is kept apart under '' rather than assumed to be any default (PC-2).
 *
 * BASELINE. For an employee, a currency and a month M, the baseline is the mean
 * of that employee's month totals in the same currency for the baselineMonths
 * calendar months immediately before M. A calendar month with no row is not
 * counted as zero: no row means no timesheet, not zero pay. If fewer than
 * minBaselineMonths of those months have a row, the status is no-baseline and
 * no variance is claimed.
 *
 * STATUS. variance = current - baseline; variancePct = variance / baseline.
 *   - increase    variancePct >=  threshold
 *   - decrease    variancePct <= -threshold
 *   - within      otherwise
 *   - no-baseline fewer than minBaselineMonths comparable months
 * A zero baseline has no percentage. Going from zero to any pay is an
 * increase; staying at zero is within.
 *
 * Month numbers are the stored 1-indexed u_month (1 = January), as they are in
 * the summary table. Periods are ordered by year * 12 + (month - 1).
 *
 * Usage:
 *   var variance = new ShiftPayVariance({ baselineMonths: 3, threshold: 0.20 });
 *   var result = variance.compute(summaryRows);
 *   // result.rows: one entry per employee x currency x month
 *   // result.skippedNonMonth: count of week rows that were ignored
 *
 * Scoped-app constraints: ES5 only (Rhino) — no let/const, arrow functions or
 * template literals.
 */
ShiftPayVariance.prototype = {

  initialize: function (config) {
    config = config || {};
    this.baselineMonths    = config.baselineMonths    || 3;
    this.minBaselineMonths = config.minBaselineMonths || 1;
    this.threshold         = (config.threshold === undefined || config.threshold === null)
                               ? 0.20 : config.threshold;
    this.money = new ShiftPayMoney();
  },

  /**
   * @param {Array} rows  [{ userId, periodType, year, month, currency, amount }]
   * @return {{rows: Array, skippedNonMonth: number}}
   */
  compute: function (rows) {
    var skipped = 0;
    var byUser = {};          // userId -> { period index -> per-currency bag }

    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (r.periodType !== 'month') { skipped++; continue; }

      var idx = this._periodIndex(r.year, r.month);
      if (!byUser[r.userId]) byUser[r.userId] = {};
      var periods = byUser[r.userId];
      if (!periods[idx]) periods[idx] = {};
      // money.add keeps a key even for a zero amount, so an unpaid month still
      // counts as a month with a row. Presence is what the baseline tests.
      this.money.add(periods[idx], r.currency, r.amount);
    }

    var out = [];
    var userIds = Object.keys(byUser).sort();
    for (var u = 0; u < userIds.length; u++) {
      out = out.concat(this._userRows(userIds[u], byUser[userIds[u]]));
    }
    return { rows: out, skippedNonMonth: skipped };
  },

  _userRows: function (userId, periods) {
    var out = [];
    var currencies = {};
    var idxs = Object.keys(periods).map(Number).sort(function (a, b) { return a - b; });

    for (var p = 0; p < idxs.length; p++) {
      for (var code in periods[idxs[p]]) currencies[code] = true;
    }

    var codes = Object.keys(currencies).sort();
    for (var c = 0; c < codes.length; c++) {
      var code = codes[c];
      for (var p2 = 0; p2 < idxs.length; p2++) {
        var idx = idxs[p2];
        var bag = periods[idx];
        if (!Object.prototype.hasOwnProperty.call(bag, code)) continue;
        out.push(this._row(userId, code, idx, bag[code], periods));
      }
    }
    return out;
  },

  _row: function (userId, currency, idx, current, periods) {
    var sum = 0;
    var count = 0;
    for (var back = 1; back <= this.baselineMonths; back++) {
      var prior = periods[idx - back];
      if (prior && Object.prototype.hasOwnProperty.call(prior, currency)) {
        sum += prior[currency];
        count++;
      }
    }

    var base = {
      userId: userId,
      year: Math.floor(idx / 12),
      month: (idx % 12) + 1,
      currency: currency,
      current: this._round(current),
      baselineMonths: count,
      baseline: null,
      variance: null,
      variancePct: null,
      status: 'no-baseline'
    };

    if (count < this.minBaselineMonths) return base;

    var baseline = sum / count;
    var variance = current - baseline;
    base.baseline = this._round(baseline);
    base.variance = this._round(variance);

    if (baseline === 0) {
      base.status = current === 0 ? 'within' : 'increase';
      return base;
    }

    var pct = variance / baseline;
    base.variancePct = Math.round(pct * 10000) / 10000;
    if (pct >= this.threshold)       base.status = 'increase';
    else if (pct <= -this.threshold) base.status = 'decrease';
    else                             base.status = 'within';
    return base;
  },

  _periodIndex: function (year, month) {
    return parseInt(year, 10) * 12 + (parseInt(month, 10) - 1);
  },

  _round: function (n) {
    return Math.round(n * 100) / 100;
  },

  type: 'ShiftPayVariance'
};
