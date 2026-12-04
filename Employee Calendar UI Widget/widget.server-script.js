(function () {
  /**
   * My Shift Submissions — Server Script
   * =====================================
   * Tables (all names configurable via widget options). The defaults are the
   * real tables — until SP-61 they were u_-prefixed names that named no table,
   * and the widget ran only because its sp_instance overrode all five:
   *   x_1995110_shift_0_shift_type                catalogue of shift types
   *   x_1995110_shift_0_u_shift_submission        per-day shift log
   *   x_1995110_shift_0_monthly_timesheet         per-month lock + approval state
   *   x_1995110_shift_0_shift_submission_summary  weekly/monthly aggregates for payroll
   *   x_1995110_shift_0_shift_co_entitlement      which compound-OC entries granted CO rights
   *
   * Holiday dates come from a cmn_schedule record whose sys_id is stored in
   * system property x_shiftpay.holiday_schedule.
   *
   * Month convention:
   *   client / JS / data.month / input.month  →  0-indexed (0 = January)
   *   stored u_month in lock/summary tables   →  1-indexed (1 = January)
   */

  var TABLE_DAY  = options.shift_table       || 'x_1995110_shift_0_u_shift_submission';
  var TABLE_LOCK = options.lock_table        || 'x_1995110_shift_0_monthly_timesheet';
  var TABLE_CAT  = options.catalog_table     || 'x_1995110_shift_0_shift_type';
  var TABLE_SUM  = options.summary_table     || 'x_1995110_shift_0_shift_submission_summary';
  var TABLE_ENT  = options.entitlement_table || 'x_1995110_shift_0_shift_co_entitlement';
  var TABLE_CHG  = options.change_table      || 'x_1995110_shift_0_shift_day_change';
  var HOLIDAY_PROP = 'x_shiftpay.holiday_schedule';
  var USER_ID    = gs.getUserID();

  // CO entitlement is an optional capability. When disabled, the server skips
  // all entitlement reads/writes and treats CO/compound-OC rows as ordinary
  // shifts governed purely by their u_allow_* flags.
  var CO_ENABLED = (options.enable_co_entitlement === undefined ||
                    options.enable_co_entitlement === '' ||
                    options.enable_co_entitlement === null)
                   ? true
                   : (options.enable_co_entitlement === true ||
                      options.enable_co_entitlement === 'true');

  // Pay estimate for the signed-in user. Off by default. When off, nothing
  // monetary goes into `data` at all: not the month/week totals, and not the
  // catalogue rate or currency either. Stripped here, never hidden in the template.
  var SHOW_PAY = options.show_pay_amounts === true || options.show_pay_amounts === 'true';
  var MONEY    = new ShiftPayMoney();

  // Every shift rule this widget applies now lives in Script Includes, so the
  // manager approval widget can apply the identical rules to a *reportee*:
  //   ShiftPayCalendarRules   catalogue, holidays, weekend/holiday role,
  //                           allow_* flags, the allowed-shift list
  //   ShiftPayEntitlements    the CO entitlement lifecycle (built by, and
  //                           shared with, the rules object above)
  // Both are parameterised by user and read the catalogue exactly once between
  // them. Never fork either: two copies of these rules drift into a pay bug.
  var RULES = new ShiftPayCalendarRules({
    userId:           USER_ID,
    catalogTable:     TABLE_CAT,
    entitlementTable: TABLE_ENT,
    holidayProperty:  HOLIDAY_PROP,
    coEnabled:        CO_ENABLED
  });

  var ENTITLEMENTS = RULES.entitlements();

  // ── Catalogue for client rendering + its configuration check ─────────────
  data.shiftCatalogue = catalogueForClient(RULES.catalogue());
  // Fail loudly, not silently: a catalogue that cannot drive the rules says so.
  data.configError    = RULES.configError();

  // Shown on the printed copy of the month; display name only, nothing else about the user.
  data.userName       = (typeof gs.getUserDisplayName === 'function') ? (gs.getUserDisplayName() || '') : '';

  // ── Determine which month we are showing ─────────────────────────────────
  var now = new GlideDateTime();
  var nowYear  = parseInt(now.getYearLocalTime(),  10);
  var nowMonth = parseInt(now.getMonthLocalTime(), 10) - 1; // → 0-indexed

  data.year  = (input && input.year  != null) ? parseInt(input.year,  10) : nowYear;
  data.month = (input && input.month != null) ? parseInt(input.month, 10) : nowMonth;
  data.todayKey = isoDate(now);

  // ── Handle write actions before re-reading the month ─────────────────────
  if (input && input.action) handleAction(input);

  // ── Load current month entries + lock status + allowedShifts ─────────────
  loadMonthInto(data, data.year, data.month);

  // ── Load last month (read-only summary panel) ─────────────────────────────
  var lmY = data.year, lmM = data.month - 1;
  if (lmM < 0) { lmM = 11; lmY--; }
  data.lastMonthYear      = lmY;
  data.lastMonthMonth     = lmM;
  data.lastMonthEntries   = readMonthEntries(lmY, lmM);
  data.lastMonthSubmitted = readSubmittedOn(lmY, lmM);


  // Catalogue, holidays, weekend/holiday classification and the allowed-shift
  // computation all moved to the ShiftPayCalendarRules Script Include. The
  // manager approval widget needs the same allowed list for a reportee before
  // it may correct one of their days, and half the rule living here is what
  // stopped it having one.


  // ============================================================ //
  // Action dispatcher                                            //
  // ============================================================ //

  function handleAction(inp) {
    var action = inp.action;
    if (action === 'loadMonth') return;

    if (isMonthLocked(data.year, data.month) && action !== 'submitMonth') {
      fail('This month is already submitted and locked.');
      return;
    }

    if (action === 'saveDay') {
      var date = inp.date, newShift = inp.shift;
      if (!date || !newShift || !isValidShift(newShift)) {
        fail('That shift or date is not valid — nothing was saved.');
        return;
      }

      var prevShift = getPrevShift(date);

      // --- Entitlement side-effects for removing prevShift ---
      var released = ENTITLEMENTS.releasePrevious(date, prevShift, newShift);
      if (!released.ok) {
        fail(released.error);
        return;
      }

      // --- Pre-check CO entitlement before writing ---
      var reserved = ENTITLEMENTS.reserveForNew(date, newShift, prevShift);
      if (!reserved.ok) {
        fail(reserved.error);
        return;
      }

      // --- Write the submission row ---
      var newEntrySysId = upsertDay(date, newShift, inp.comment);

      // --- Entitlement side-effects for adding newShift ---
      ENTITLEMENTS.commitForNew(date, newShift, prevShift, newEntrySysId, reserved.entitlementId);

      recomputeAggregates([date]);
    }

    else if (action === 'clearDay') {
      var clDate = inp.date;
      if (!clDate) {
        fail('No date was given — nothing was cleared.');
        return;
      }
      var clPrev = getPrevShift(clDate);
      // No new shift: passing null selects the "cannot clear" wording.
      var clReleased = ENTITLEMENTS.releasePrevious(clDate, clPrev, null);
      if (!clReleased.ok) {
        fail(clReleased.error);
        return;
      }
      deleteDay(clDate);
      recomputeAggregates([clDate]);
    }

    else if (action === 'bulkSave') {
      var bShift = inp.shift;
      if (!isValidShift(bShift)) {
        fail('That shift is not valid — nothing was saved.');
        return;
      }
      // CO and compound-OC must be logged individually (entitlement validation too complex for bulk).
      // Only relevant while CO entitlement is enabled; otherwise they are ordinary shifts.
      if (ENTITLEMENTS.blocksBulk(bShift)) {
        fail('This shift type cannot be applied in bulk — please log it on each date individually.');
        return;
      }
      var bDates = inp.dates || [];
      for (var i = 0; i < bDates.length; i++) upsertDay(bDates[i], bShift, null);
      if (bDates.length) recomputeAggregates(bDates);
    }

    else if (action === 'copyPreviousMonth') {
      copyPreviousMonth(data.year, data.month);
    }

    else if (action === 'submitMonth') {
      submitMonth(inp.year, inp.month);
    }
  }

  function fail(msg) {
    data.error = msg;
    gs.addErrorMessage(msg);
  }


  // ============================================================ //
  // Read helpers                                                  //
  // ============================================================ //

  function loadMonthInto(out, y, m) {
    var ts = readTimesheet(y, m);
    out.entries        = readMonthEntries(y, m);
    out.comments       = readMonthComments(y, m);
    out.locked         = ts.locked;
    out.submittedOn    = ts.submittedOn;
    // Approval state, for the banner. status is '' when nothing was ever submitted.
    out.status         = ts.status;
    out.managerComment = ts.managerComment;
    out.approver       = ts.approver;
    out.actionedOn     = ts.actionedOn;
    out.allowedShifts  = RULES.allowedForMonth(y, m);
    out.corrections    = readCorrections(y, m);
    out.holidayNames   = RULES.holidayNamesForMonth(y, m);
    // Admin-facing notice only; it never changes what is allowed.
    out.holidayConfigError = RULES.holidayConfigError();
    // Read after any write above, so every action returns fresh figures.
    if (SHOW_PAY) out.pay = readPay(y, m);
    // Empty when CO entitlement is off (the Script Include short-circuits).
    out.entitlements   = CO_ENABLED
      ? ENTITLEMENTS.listForDisplay(y + '-' + pad(m + 1) + '-01',
                                    y + '-' + pad(m + 1) + '-' + pad(daysInMonth(y, m)),
                                    data.todayKey)
      : [];
  }

  /**
   * Catalogue rows as sent to the browser. Rate and currency are copied only
   * when pay is shown; the Script Include's own rows are left untouched.
   */
  function catalogueForClient(rows) {
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var row = {};
      for (var k in rows[i]) {
        if (!SHOW_PAY && (k === 'rate' || k === 'currency')) continue;
        row[k] = rows[i][k];
      }
      out.push(row);
    }
    return out;
  }

  /**
   * The user's frozen summary rows for the month, as per-currency totals
   * (lists of {currency, amount}, never added across currencies). Weeks are
   * keyed by Monday and clipped to the month by the aggregator; every week
   * touching the month is listed, a week with no rows totalling nothing.
   */
  function readPay(y, m) {
    var zero = MONEY.sharedCurrency(RULES.catalogue());
    var monthBag = {}, weekBags = {}, weekOrder = [];

    var dim = daysInMonth(y, m);
    for (var d = 1; d <= dim; d++) {
      var offset = (new Date(y, m, d).getDay() + 6) % 7;   // Monday = 0
      var mon = new Date(y, m, d - offset);
      var key = mon.getFullYear() + '-' + pad(mon.getMonth() + 1) + '-' + pad(mon.getDate());
      if (!weekBags[key]) { weekBags[key] = {}; weekOrder.push(key); }
    }

    var gr = new GlideRecord(TABLE_SUM);
    gr.addQuery('u_user',  USER_ID);
    gr.addQuery('u_year',  y);
    gr.addQuery('u_month', m + 1);
    gr.addQuery('u_period_type', 'IN', 'month,week');
    gr.query();
    while (gr.next()) {
      var cur = gr.getValue('u_currency'), amt = gr.getValue('u_amount');
      if (gr.getValue('u_period_type') === 'month') {
        MONEY.add(monthBag, cur, amt);
      } else {
        var ps = gr.getValue('u_period_start');
        if (weekBags[ps]) MONEY.add(weekBags[ps], cur, amt);
      }
    }

    var weeks = [];
    for (var i = 0; i < weekOrder.length; i++) {
      weeks.push({ periodStart: weekOrder[i], amounts: MONEY.toList(weekBags[weekOrder[i]], zero) });
    }
    return { month: MONEY.toList(monthBag, zero), weeks: weeks };
  }

  /**
   * Corrections a manager made to the signed-in user's own days in the month,
   * newest first. Read-only; any failure yields an empty list so the calendar
   * itself still loads.
   */
  function readCorrections(y, m) {
    var list = [];
    try {
      var gr = new GlideRecord(TABLE_CHG);
      if (!gr.isValid()) return list;
      gr.addQuery('user', USER_ID);
      gr.addQuery('date', '>=', y + '-' + pad(m + 1) + '-01');
      gr.addQuery('date', '<=', y + '-' + pad(m + 1) + '-' + pad(daysInMonth(y, m)));
      gr.orderByDesc('changed_on');
      gr.query();
      while (gr.next()) {
        list.push({
          date:          gr.getValue('date'),
          previousShift: gr.getValue('previous_shift') || '',
          newShift:      gr.getValue('new_shift') || '',
          reason:        gr.getValue('reason') || '',
          changedBy:     gr.getDisplayValue('changed_by') || '',
          changedOn:     gr.getDisplayValue('changed_on') || ''
        });
      }
    } catch (e) {
      gs.warn('ShiftPay calendar: could not read corrections: ' + e);
      return [];
    }
    return list;
  }

  function readMonthEntries(y, m) {
    var entries = {};
    var gr = monthGr(y, m);
    while (gr.next()) entries[gr.getValue('u_date')] = gr.getValue('u_shift_type');
    return entries;
  }

  function readMonthComments(y, m) {
    var comments = {};
    var gr = monthGr(y, m);
    while (gr.next()) {
      var cmt = gr.getValue('u_comment');
      if (cmt) comments[gr.getValue('u_date')] = cmt;
    }
    return comments;
  }

  function monthGr(y, m) {
    var from = y + '-' + pad(m + 1) + '-01';
    var to   = y + '-' + pad(m + 1) + '-' + pad(daysInMonth(y, m));
    var gr = new GlideRecord(TABLE_DAY);
    gr.addQuery('u_user', USER_ID);
    gr.addQuery('u_date', '>=', from);
    gr.addQuery('u_date', '<=', to);
    gr.query();
    return gr;
  }

  /**
   * The whole approval state of one month, in a single read.
   *
   * A month is LOCKED when a timesheet row exists and it has not been rejected.
   * Rejection deliberately reopens the month so the employee can fix and
   * resubmit — before the approval flow existed, the mere presence of this row
   * meant "locked forever" and there was no way back.
   */
  function readTimesheet(y, m) {
    var gr = new GlideRecord(TABLE_LOCK);
    gr.addQuery('u_user',  USER_ID);
    gr.addQuery('u_year',  y);
    gr.addQuery('u_month', m + 1);
    gr.setLimit(1);
    gr.query();

    if (!gr.next()) {
      return {
        exists: false, sysId: '', status: '', submittedOn: '',
        managerComment: '', approver: '', actionedOn: '', locked: false
      };
    }

    // Rows written before the status column existed read as empty; treat those
    // as submitted, which is what their presence used to mean.
    var status = gr.getValue('status') || 'submitted';
    return {
      exists:         true,
      sysId:          gr.getUniqueValue(),
      status:         status,
      submittedOn:    gr.getDisplayValue('u_submitted_on') || '',
      managerComment: gr.getValue('manager_comment') || '',
      approver:       gr.getDisplayValue('approver') || '',
      actionedOn:     gr.getDisplayValue('actioned_on') || '',
      locked:         status !== 'rejected'
    };
  }

  function readSubmittedOn(y, m) {
    return readTimesheet(y, m).submittedOn;
  }

  function isMonthLocked(y, m) {
    return readTimesheet(y, m).locked;
  }

  function getPrevShift(date) {
    var gr = new GlideRecord(TABLE_DAY);
    gr.addQuery('u_user', USER_ID);
    gr.addQuery('u_date', date);
    gr.setLimit(1);
    gr.query();
    return gr.next() ? gr.getValue('u_shift_type') : null;
  }


  // ============================================================ //
  // Write helpers                                                 //
  // ============================================================ //

  function upsertDay(date, shift, comment) {
    if (!date || !shift) return null;
    var gr = new GlideRecord(TABLE_DAY);
    gr.addQuery('u_user', USER_ID);
    gr.addQuery('u_date', date);
    gr.setLimit(1);
    gr.query();
    if (gr.next()) {
      gr.setValue('u_shift_type', shift);
      if (comment !== null && comment !== undefined) gr.setValue('u_comment', comment);
      gr.update();
      return gr.getUniqueValue();
    } else {
      gr.initialize();
      gr.setValue('u_user',       USER_ID);
      gr.setValue('u_date',       date);
      gr.setValue('u_shift_type', shift);
      gr.setValue('u_comment',    comment || '');
      return gr.insert();
    }
  }

  function deleteDay(date) {
    if (!date) return;
    var gr = new GlideRecord(TABLE_DAY);
    gr.addQuery('u_user', USER_ID);
    gr.addQuery('u_date', date);
    gr.query();
    while (gr.next()) gr.deleteRecord();
  }

  /**
   * Last month's roster, offered as a starting point for a stable rotation.
   *
   * The pattern is copied by weekday number — the 1st of last month lands on the
   * 1st of this one — and only onto days that are still empty, so a day the
   * employee has already logged is never overwritten. Two gates, both the same
   * ones bulkSave already applies, and both enforced here because this action is
   * callable from the browser with any payload:
   *   isAllowedOn   the shift must be legal for THIS user on THIS date. A
   *                 Saturday pattern does not become legal just because the 1st
   *                 falls on a Monday this month.
   *   blocksBulk    grants_co and consumes_co stay out. Copying either would
   *                 mint or spend CO rights across a month without the per-day
   *                 check those shifts exist to force.
   * A day that fails either gate is skipped, not failed: the rest of the pattern
   * is still a useful starting point, and the skipped days stay blank for the
   * employee to log by hand.
   */
  function copyPreviousMonth(y, m) {
    var srcY = y, srcM = m - 1;
    if (srcM < 0) { srcM = 11; srcY--; }
    var source = readMonthEntries(srcY, srcM);
    var target = readMonthEntries(y, m);
    var written = [];
    var dim = daysInMonth(y, m);
    var srcDim = daysInMonth(srcY, srcM);

    for (var d = 1; d <= dim && d <= srcDim; d++) {
      var srcKey = srcY + '-' + pad(srcM + 1) + '-' + pad(d);
      var dstKey = y    + '-' + pad(m + 1)    + '-' + pad(d);
      var shift  = source[srcKey];
      if (!shift || target[dstKey]) continue;
      if (!isValidShift(shift)) continue;
      if (ENTITLEMENTS.blocksBulk(shift)) continue;
      if (!RULES.isAllowedOn(dstKey, shift)) continue;
      upsertDay(dstKey, shift, null);
      written.push(dstKey);
    }
    if (written.length) recomputeAggregates(written);
  }

  function submitMonth(y, m) {
    var ts = readTimesheet(y, m);
    // Already with the manager, or already approved — nothing to do.
    if (ts.exists && ts.status !== 'rejected') {
      fail('This month has already been submitted.');
      return;
    }

    var entries = readMonthEntries(y, m);
    var missing = 0, dim = daysInMonth(y, m);
    for (var d = 1; d <= dim; d++) {
      var dt = new Date(y, m, d), dow = dt.getDay();
      if (dow === 0 || dow === 6) continue;
      if (!entries[y + '-' + pad(m + 1) + '-' + pad(d)]) missing++;
    }
    if (missing > 0) {
      fail('Cannot submit: ' + missing + ' weekday(s) still unlogged.');
      return;
    }

    var gr = new GlideRecord(TABLE_LOCK);
    if (ts.exists) {
      // Resubmitting after a rejection: reuse the row and clear the old
      // decision, so one month never has two timesheet rows. The manager must
      // act again — a resubmission restarts the approval step.
      if (!gr.get(ts.sysId)) {
        fail('Cannot resubmit: the timesheet record could not be found.');
        return;
      }
      gr.setValue('status',          'submitted');
      gr.setValue('approver',        '');
      gr.setValue('actioned_on',     '');
      gr.setValue('manager_comment', '');
      gr.setValue('u_submitted_on',  new GlideDateTime());
      gr.update();
      gs.addInfoMessage('Shift submissions for ' + y + '-' + pad(m + 1) + ' resubmitted for approval.');
    } else {
      gr.initialize();
      gr.setValue('u_user',         USER_ID);
      gr.setValue('u_year',         y);
      gr.setValue('u_month',        m + 1);
      gr.setValue('status',         'submitted');
      gr.setValue('u_submitted_on', new GlideDateTime());
      gr.insert();
      gs.addInfoMessage('Shift submissions for ' + y + '-' + pad(m + 1) + ' submitted for approval.');
    }
  }


  // Entitlement helpers moved to the ShiftPayEntitlements Script Include —
  // find/insert/consume/release/delete and the weekday window arithmetic all
  // live there now, parameterised by user so the manager widget shares them.


  // ============================================================ //
  // Aggregate helpers                                             //
  // ============================================================ //

  // Weekly/monthly aggregation lives in the ShiftPayAggregator Script Include so
  // the manager approval widget can run the identical logic against a reportee's
  // data. Everything it needs is passed in; it hard-wires nothing about "me".
  function recomputeAggregates(dates) {
    new ShiftPayAggregator({
      userId:       USER_ID,
      dayTable:     TABLE_DAY,
      summaryTable: TABLE_SUM,
      catalogTable: TABLE_CAT
    }).recompute(dates);
  }


  // ============================================================ //
  // Date utilities                                                //
  // ============================================================ //

  // mondayOf / firstOfMonthKey / lastOfMonthKey / addDays / maxDate / minDate
  // moved to the ShiftPayAggregator Script Include — they were used only by the
  // aggregate code. pad() and daysInMonth() stay: the rest of this script uses them.

  function isValidShift(sysId) { return RULES.isValidShift(sysId); }

  function isoDate(gdt) { return gdt.getDate().getValue(); }

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function daysInMonth(y, m) { return new Date(y, m + 1, 0).getDate(); }

})();
