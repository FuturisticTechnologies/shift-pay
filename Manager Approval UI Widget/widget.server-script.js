(function () {
  /**
   * Team Timesheet Approvals — Server Script
   * ========================================
   * The manager-facing half of ShiftPay. Lists each direct reportee's timesheet
   * for one month with its shift mix and cost, and lets the manager approve or
   * reject it.
   *
   * Tables (all names configurable via widget options). NOTE the defaults are
   * the real, fully-qualified table names on the instance — the employee widget
   * ships generic `u_`-prefixed defaults that are always overridden by instance
   * options and have therefore never actually run.
   *
   * Month convention matches the calendar widget:
   *   input.month / data.month           →  0-indexed (0 = January)
   *   stored u_month on timesheet/summary →  1-indexed
   *
   * SECURITY. Reportee scoping is enforced on every action, not just on the
   * read. `assertReportee` re-checks the target against the manager hierarchy
   * before any write, because `c.server.get({...})` is callable from the
   * browser with any payload the user cares to type.
   *
   * Money. Totals are lists of {currency, amount}, built by ShiftPayMoney, so
   * different currencies are never added together (BR-X6).
   *
   * Shared logic. Nothing about shift rules or pay is reimplemented here:
   *   ShiftPayCalendarRules  what a reportee may legally log on a date
   *   ShiftPayEntitlements   the CO lifecycle (obtained via the rules object)
   *   ShiftPayAggregator     weekly/monthly totals with the rate snapshot
   * All three are parameterised by user, which is what makes a manager able to
   * act on a reportee at all. Forking any of them would let the two screens
   * disagree about someone's pay.
   *
   * Scoped app → ES5 only (Rhino): no let/const, arrow functions or template
   * literals in this file.
   */

  var TABLE_LOCK  = options.lock_table       || 'x_1995110_shift_0_monthly_timesheet';
  var TABLE_SUM   = options.summary_table    || 'x_1995110_shift_0_shift_submission_summary';
  var TABLE_CAT   = options.catalog_table    || 'x_1995110_shift_0_shift_type';
  var TABLE_DAY   = options.shift_table      || 'x_1995110_shift_0_u_shift_submission';
  var TABLE_AUDIT = options.audit_table      || 'x_1995110_shift_0_shift_day_change';
  var TABLE_ENT   = options.entitlement_table || 'x_1995110_shift_0_shift_co_entitlement';
  var TABLE_REMIND = options.reminder_table  || 'x_1995110_shift_0_shift_reminder';
  var MANAGER_FIELD = options.manager_field  || 'manager';

  // How many past decisions the History tab loads. Bounded on purpose: it is a
  // recent-activity log, not an export.
  var HISTORY_LIMIT = parseInt(options.history_limit, 10) || 100;

  // Queue page sizes the manager can pick from, and which one a fresh load
  // starts on. Anything not in the list falls back to 25 rather than being
  // trusted, so a typo in the option cannot produce a one-row or unbounded page.
  var PAGE_SIZES = [10, 25, 50, 100];
  var PAGE_SIZE  = parseInt(options.default_page_size, 10);
  if (PAGE_SIZES.indexOf(PAGE_SIZE) === -1) PAGE_SIZE = 25;

  // manager_comment is String(1000). The platform truncates silently past that, so
  // the limit is stated and enforced here; the dialogs' counters read the same
  // number from data.commentMax rather than repeating it.
  var COMMENT_MAX = 1000;

  // Quick reasons for the reject dialogs, from a '|'-separated option. Cleaned
  // here, not trusted: blanks and duplicates dropped, each capped, at most ten.
  // Same default as option-schema.json: an option never saved reads as undefined,
  // and an empty string is a deliberate "no quick reasons".
  var DEFAULT_REASONS = 'Missing on-call dates|Wrong shift on holiday|Weekdays not fully logged|Leave days need a comment';
  var REASON_MAX_LEN = 200, REASON_MAX_COUNT = 10;
  var REJECTION_REASONS = (function (raw) {
    var out = [], seen = {};
    var parts = ('' + (raw === undefined || raw === null ? '' : raw)).split('|');
    for (var i = 0; i < parts.length && out.length < REASON_MAX_COUNT; i++) {
      var t = parts[i].replace(/^\s+|\s+$/g, '').substring(0, REASON_MAX_LEN);
      if (t && !seen[t.toLowerCase()]) { seen[t.toLowerCase()] = true; out.push(t); }
    }
    return out;
  })(options.rejection_reasons === undefined ? DEFAULT_REASONS : options.rejection_reasons);

  // Thresholds for the advisory review flags. Each is clamped to a sane range and
  // falls back to its default when absent or junk, so a bad option can neither
  // disable the flags by accident nor flag every month.
  function intOption(name, fallback, min, max) {
    var n = parseInt(options[name], 10);
    return (isNaN(n) || n < min || n > max) ? fallback : n;
  }
  var FLAG_ONCALL_DAYS    = intOption('variance_oncall_days', 6, 1, 31);
  var FLAG_COST_PCT       = intOption('variance_cost_pct', 20, 1, 500);
  var FLAG_BASELINE_MONTHS = intOption('variance_baseline_months', 3, 1, 12);
  var FLAG_MAX_RUN_DAYS   = intOption('variance_max_run_days', 10, 3, 31);

  // Reminders to reportees who have not submitted. A timesheet is overdue once
  // SUBMIT_WINDOW_DAYS have passed since the month ended. Same clamp-and-fall-back
  // treatment as the other numeric options.
  var REMINDERS_ON = !(options.enable_reminders === false || options.enable_reminders === 'false');
  var SUBMIT_WINDOW_DAYS = intOption('submission_window_days', 5, 0, 31);
  var REMINDER_EVENT = 'x_1995110_shift_0.timesheet_reminder';

  var USER_ID = gs.getUserID();

  // Must match the employee calendar's option of the same name: a correction
  // applies the identical entitlement rules the employee was held to, and the
  // two screens disagreeing about whether CO exists would be worse than either
  // setting on its own.
  var CO_ENABLED = ShiftPayFeatures.coEnabled(options.enable_co_entitlement);

  // Whether this manager may see money at all. Enforced server-side: when off,
  // amounts are never put on `data`, rather than merely hidden by the template.
  var SHOW_PAY = (options.show_pay_amounts === undefined ||
                  options.show_pay_amounts === '' ||
                  options.show_pay_amounts === null)
                 ? true
                 : (options.show_pay_amounts === true ||
                    options.show_pay_amounts === 'true');

  // Export is a client-side feature, so the server only says whether to offer it.
  // Anything but an explicit false/'false' leaves it on.
  data.remindersEnabled = REMINDERS_ON;
  data.exportEnabled =!(options.enable_export === false || options.enable_export === 'false');

  data.showPay = SHOW_PAY;
  data.pageSizes = PAGE_SIZES;
  data.commentMax = COMMENT_MAX;
  data.rejectionReasons = REJECTION_REASONS;
  // The signed-in manager's own id: the client keys their saved view on it, so two
  // managers sharing a browser never inherit each other's filters.
  data.userId = USER_ID;
  data.defaultPageSize = PAGE_SIZE;

  // ── Which month are we showing ───────────────────────────────────────────
  var now = new GlideDateTime();
  data.year  = (input && input.year  != null) ? parseInt(input.year,  10)
                                              : parseInt(now.getYearLocalTime(), 10);
  data.month = (input && input.month != null) ? parseInt(input.month, 10)
                                              : parseInt(now.getMonthLocalTime(), 10) - 1;
  data.monthLabel = monthLabel(data.year, data.month);

  // Generate last 6 months for tabs
  data.months = [];
  var tempY = data.year;
  var tempM = data.month;
  for (var i = 0; i < 6; i++) {
    data.months.push({ year: tempY, month: tempM, label: monthLabel(tempY, tempM) });
    tempM--;
    if (tempM < 0) { tempM = 11; tempY--; }
  }

  // ── Who reports to me ────────────────────────────────────────────────────
  // Built before any action runs: it is both the queue's row set and the
  // authorisation set every write is checked against.
  var reportees   = loadReportees();
  var reporteeMap = {};
  for (var ri = 0; ri < reportees.length; ri++) reporteeMap[reportees[ri].userId] = true;

  data.canManage      = reportees.length > 0;
  data.reporteeCount  = reportees.length;

  // ── Catalogue (chip colours, names, order) ───────────────────────────────
  // Read through ShiftPayCalendarRules, the same class the employee calendar
  // uses, so a correction is judged against exactly the rules the employee was
  // offered. The catalogue is user-independent, so it is read once here and
  // handed to each per-reportee rules object below.
  var CATALOGUE_RULES = new ShiftPayCalendarRules({
    catalogTable: TABLE_CAT,
    coEnabled:    CO_ENABLED
  });
  var catalogue   = CATALOGUE_RULES.catalogue();
  var catalogById = CATALOGUE_RULES.catalogById();
  data.shiftCatalogue = projectCatalogue(catalogue);
  data.configError    = CATALOGUE_RULES.configError();

  // Labels a total of nothing; every other currency comes off the summary rows.
  var MONEY         = new ShiftPayMoney();
  var ZERO_CURRENCY = MONEY.sharedCurrency(catalogue);

  // ── Actions run before the re-read, so the response is already fresh ─────
  data.actionError = '';
  data.detail  = null;   // populated only by the loadDetail action
  data.history = null;   // populated only by the loadHistory action
  data.historyMeta = null;   // {total, offset, pageSize, hasMore} for that page
  if (input && input.action) handleAction(input);

  // ── Build the queue ──────────────────────────────────────────────────────
  loadQueueInto(data, data.year, data.month);


  // ============================================================ //
  // Action dispatcher                                            //
  // ============================================================ //

  function handleAction(inp) {
    var action = inp.action;
    if (action === 'loadQueue') return;

    if (action === 'loadHistory') {
      // Fetched on demand rather than on every load: it is a whole-history
      // query and most visits to this screen never open the tab.
      data.history = readHistory(inp);
      return;
    }

    if (action === 'loadDetail') {
      // Read-only drill-in. Still gated: a manager may not read a
      // non-reportee's day-by-day detail any more than they may action it.
      if (!assertReportee(inp.userId)) return;
      data.detail = readDetail(inp.userId, data.year, data.month);
      return;
    }

    if (action === 'approve') {
      var aErr = actionOne(inp.userId, data.year, data.month, 'approved', inp.comment || '');
      if (aErr) fail(aErr);
    }

    else if (action === 'reject') {
      // A reason is the entire point of a rejection — the employee has to know
      // what to fix. Enforced here, not only in the dialog.
      var rReasonErr = reasonError(inp.comment);
      if (rReasonErr) {
        fail(rReasonErr);
        return;
      }
      var rErr = actionOne(inp.userId, data.year, data.month, 'rejected', trim(inp.comment));
      if (rErr) fail(rErr);
    }

    else if (action === 'bulkApprove' || action === 'bulkReject') {
      var isReject = action === 'bulkReject';
      var bComment = trim(inp.comment);
      // One comment, applied to every rejected timesheet — FR-M7.
      var bReasonErr = isReject ? reasonError(inp.comment) : '';
      if (bReasonErr) {
        fail(bReasonErr);
        return;
      }
      var ids = inp.userIds || [];
      if (!ids.length) {
        fail('Nothing selected.');
        return;
      }
      actionMany(ids, data.year, data.month, isReject ? 'rejected' : 'approved', bComment);
    }

    else if (action === 'sendReminder') {
      var remErr = remindOne(inp.userId, data.year, data.month);
      if (remErr) fail(remErr);
      else gs.addInfoMessage('Reminder sent for ' + data.monthLabel + '.');
    }

    else if (action === 'bulkReminder') {
      var remIds = inp.userIds || [];
      if (!remIds.length) {
        fail('Nothing selected.');
        return;
      }
      remindMany(remIds, data.year, data.month);
    }

    else if (action === 'correctDay') {
      correctDay(inp);
      // Re-read the panel the manager is looking at, whether or not the write
      // succeeded: on success it shows the new day and the new totals, on
      // failure it shows that nothing moved.
      if (reporteeMap[inp.userId]) {
        data.detail = readDetail(inp.userId, data.year, data.month);
      }
    }
  }

  /**
   * Change or clear one day of a reportee's submitted timesheet.
   *
   * The manager's most dangerous action: it rewrites someone else's pay. Every
   * guard below is server-side because `c.server.get({...})` is callable from
   * the browser with any payload, and the client's dropdown filtering is a
   * convenience, not a control.
   *
   * Passing an empty `shift` clears the day.
   */
  function correctDay(inp) {
    var userId = inp.userId;
    var date   = trim(inp.date);
    var reason = trim(inp.reason);
    // '' means clear. Normalised to null so the entitlement class picks the
    // "Cannot clear" wording rather than "Cannot change this entry".
    var newShift = trim(inp.shift) || null;

    if (!assertReportee(userId)) return false;

    // A correction to someone else's pay without a stated reason is unauditable.
    if (!reason) {
      fail('A reason is required to correct a day.');
      return false;
    }

    // The date must belong to the month on screen. Without this a hand-made
    // payload could edit a month whose status was never checked.
    if (!isDateInMonth(date, data.year, data.month)) {
      fail('That date is not in ' + data.monthLabel + '.');
      return false;
    }

    // BR-M12 / design decision 3: only a submitted month is the manager's to
    // correct. Approved is final, rejected is back with the employee, and a
    // month never submitted has nothing to correct.
    var ts = readTimesheets(userId, data.year, data.month)[userId] || null;
    var status = ts ? ts.status : '';
    if (status !== 'submitted') {
      fail(status === 'approved'
        ? 'That timesheet is already approved and can no longer be corrected.'
        : (status === 'rejected'
            ? 'That timesheet was rejected and is back with the employee to fix.'
            : 'That timesheet has not been submitted yet.'));
      return false;
    }

    // The reportee's own rule set — their entitlements, not the manager's.
    var rules = rulesFor(userId);
    var ent   = rules.entitlements();

    if (newShift && !rules.isValidShift(newShift)) {
      fail('That is not an active shift type.');
      return false;
    }

    // The correction must be a shift the employee could legally have logged
    // themselves: weekday/weekend role, the allow_* flags, and for CO an open
    // entitlement window. A manager may fix a mistake, not mint an exception.
    if (newShift && !rules.isAllowedOn(date, newShift)) {
      fail('That shift type is not allowed on ' + date + ' for this employee.');
      return false;
    }

    var prevShift = getDayShift(userId, date);
    if (prevShift === newShift || (!prevShift && !newShift)) {
      fail('That day already reads as requested — nothing to correct.');
      return false;
    }

    // ── The three-phase day change, bracketing the write ──
    // The entitlement decision has to be made before the row exists and
    // recorded after it does, so these three calls cannot be collapsed.
    var released = ent.releasePrevious(date, prevShift, newShift);
    if (!released.ok) {
      fail(released.error);
      return false;
    }

    var reserved = ent.reserveForNew(date, newShift, prevShift);
    if (!reserved.ok) {
      fail(reserved.error);
      return false;
    }

    var entrySysId = newShift ? upsertDay(userId, date, newShift) : null;
    if (!newShift) deleteDay(userId, date);

    ent.commitForNew(date, newShift, prevShift, entrySysId, reserved.entitlementId);

    // Audit before aggregating: if the recompute were to fail, the record of
    // who changed what still exists.
    writeAudit(userId, date, prevShift, newShift, reason);

    // Aggregates are recomputed, never incremented — and for the reportee, which
    // is the whole reason ShiftPayAggregator is parameterised by user.
    new ShiftPayAggregator({
      userId:       userId,
      dayTable:     TABLE_DAY,
      summaryTable: TABLE_SUM,
      catalogTable: TABLE_CAT
    }).recompute([date]);

    gs.addInfoMessage('Corrected ' + date + '.');
    return true;
  }

  /** A rules object scoped to one reportee, reusing the single catalogue read. */
  function rulesFor(userId) {
    return new ShiftPayCalendarRules({
      userId:           userId,
      catalogue:        catalogue,
      catalogTable:     TABLE_CAT,
      entitlementTable: TABLE_ENT,
      coEnabled:        CO_ENABLED
    });
  }

  /**
   * Approve or reject one timesheet.
   *
   * Every guard runs per row, so the bulk paths get the same protection for
   * free by looping this rather than writing their own query.
   *
   * Returns '' on success, or the refusal message — it does not raise the
   * message itself. The single-row path shows it straight away; the bulk path
   * collects the refusals into one summary, because twenty growls telling a
   * manager their screen was stale is worse than one line saying so.
   */
  function actionOne(userId, y, m, newStatus, comment) {
    if (!isReportee(userId)) return nonReporteeRefusal(userId);

    var gr = new GlideRecord(TABLE_LOCK);
    gr.addQuery('u_user',  userId);
    gr.addQuery('u_year',  y);
    gr.addQuery('u_month', m + 1);
    gr.setLimit(1);
    gr.query();

    if (!gr.next()) return 'That timesheet has not been submitted yet.';

    // Only Submitted → Approved / Rejected is legal. Anything else means the
    // screen was stale or the payload was hand-made.
    var current = gr.getValue('status') || 'submitted';
    if (current !== 'submitted') {
      return 'That timesheet is already ' + current + ' and cannot be actioned again.';
    }

    gr.setValue('status',          newStatus);
    gr.setValue('approver',        USER_ID);
    gr.setValue('actioned_on',     new GlideDateTime());
    gr.setValue('manager_comment', comment);
    gr.update();
    return '';
  }

  /**
   * Approve or reject many timesheets in one action (FR-M6 / FR-M7).
   *
   * Deliberately a loop over actionOne rather than a bulk query: every
   * authorisation and state guard then applies per row, and a row that has
   * moved since the screen was drawn is skipped rather than forced. One
   * rejection comment is applied to every rejected row, per FR-M7.
   */
  function actionMany(userIds, y, m, newStatus, comment) {
    var done = 0;
    var refusals = [];   // distinct messages, in the order first seen
    for (var i = 0; i < userIds.length; i++) {
      var err = actionOne(userIds[i], y, m, newStatus, comment);
      if (!err) { done++; continue; }
      if (refusals.indexOf(err) === -1) refusals.push(err);
    }

    var verb  = newStatus === 'approved' ? 'Approved' : 'Rejected';
    var total = userIds.length;

    if (done) {
      gs.addInfoMessage(verb + ' ' + done +
        (total > done ? ' of ' + total : '') +
        ' timesheet' + (done === 1 ? '' : 's') + ' for ' + data.monthLabel + '.');
    }
    if (refusals.length) {
      fail((total - done) + ' could not be actioned — ' + refusals.join(' '));
    }
    return done;
  }

  /**
   * Remind one reportee that a month is still outstanding. Like actionOne it
   * RETURNS its refusal rather than raising it, so the bulk path can fold many
   * into one line. Every guard is server-side: the button being hidden or
   * disabled in the template protects nothing.
   *
   *  - reportee only (a refusal that does not say whether the user exists)
   *  - the month must really be outstanding: a submitted or approved timesheet
   *    needs no nudge, and re-checking here defeats a stale screen
   *  - one reminder per person per month per day
   */
  function remindOne(userId, y, m) {
    if (!REMINDERS_ON) return 'Reminders are switched off.';
    if (!isReportee(userId)) return nonReporteeRefusal(userId);

    var ts = readTimesheets(userId, y, m)[userId];
    if (ts && ts.status !== 'rejected') {
      return 'That timesheet is already ' + ts.status + ', so there is nothing to remind.';
    }

    var prior = readReminders(userId, y, m)[userId];
    if (prior && prior.raw.substring(0, 10) === todayKey()) {
      return 'They were already reminded today (' + prior.display + ').';
    }

    var log = new GlideRecord(TABLE_REMIND);
    log.initialize();
    log.setValue('user',    userId);
    log.setValue('period',  periodOf(y, m));
    log.setValue('sent_by', USER_ID);
    log.setValue('sent_on', new GlideDateTime());
    log.insert();

    // The platform's notification does the sending; parm1 is the month label.
    var target = new GlideRecord('sys_user');
    if (target.get(userId)) gs.eventQueue(REMINDER_EVENT, target, monthLabel(y, m), USER_ID);
    return '';
  }

  /** Remind many; one summary line, never one message per person. */
  function remindMany(userIds, y, m) {
    var done = 0, refusals = [];
    for (var i = 0; i < userIds.length; i++) {
      var err = remindOne(userIds[i], y, m);
      if (!err) { done++; continue; }
      if (refusals.indexOf(err) === -1) refusals.push(err);
    }
    if (done) {
      gs.addInfoMessage('Reminder sent to ' + done + (userIds.length > done ? ' of ' + userIds.length : '') +
        ' reportee' + (done === 1 ? '' : 's') + ' for ' + data.monthLabel + '.');
    }
    if (refusals.length) fail((userIds.length - done) + ' not reminded — ' + refusals.join(' '));
    return done;
  }

  /** Is this user one of my direct reportees? The pure predicate, no side effects. */
  function isReportee(userId) {
    return !!(userId && reporteeMap[userId]);
  }

  /**
   * The authorisation gate. A manager may only ever touch a direct reportee's
   * timesheet; anything else is refused without saying whether the user exists.
   */
  function assertReportee(userId) {
    if (isReportee(userId)) return true;
    fail(nonReporteeRefusal(userId));
    return false;
  }

  /** Logs the attempt and returns the deliberately uninformative refusal. */
  function nonReporteeRefusal(userId) {
    gs.warn('[ShiftPay] ' + USER_ID + ' attempted to action a non-reportee timesheet (' + userId + ')');
    return 'You can only action timesheets for your own direct reportees.';
  }

  function fail(msg) {
    data.actionError = msg;
    gs.addErrorMessage(msg);
  }


  // ============================================================ //
  // Writes                                                       //
  // ============================================================ //

  function getDayShift(userId, date) {
    var gr = new GlideRecord(TABLE_DAY);
    gr.addQuery('u_user', userId);
    gr.addQuery('u_date', date);
    gr.setLimit(1);
    gr.query();
    return gr.next() ? gr.getValue('u_shift_type') : null;
  }

  /**
   * Set the shift on one day, leaving u_comment alone.
   *
   * The comment is the employee's own note. A manager correcting the shift type
   * has no business rewriting it, and the reason for the correction is captured
   * in the audit row instead.
   */
  function upsertDay(userId, date, shift) {
    var gr = new GlideRecord(TABLE_DAY);
    gr.addQuery('u_user', userId);
    gr.addQuery('u_date', date);
    gr.setLimit(1);
    gr.query();
    if (gr.next()) {
      gr.setValue('u_shift_type', shift);
      gr.update();
      return gr.getUniqueValue();
    }
    gr.initialize();
    gr.setValue('u_user',       userId);
    gr.setValue('u_date',       date);
    gr.setValue('u_shift_type', shift);
    return gr.insert();
  }

  function deleteDay(userId, date) {
    var gr = new GlideRecord(TABLE_DAY);
    gr.addQuery('u_user', userId);
    gr.addQuery('u_date', date);
    gr.query();
    while (gr.next()) gr.deleteRecord();
  }

  /**
   * One audit row per correction: who changed which day, from what to what, and
   * why. The employee sees this on their calendar and the manager sees it in the
   * review panel — a silent edit to someone's pay is the thing this prevents.
   */
  function writeAudit(userId, date, prevShift, newShift, reason) {
    var gr = new GlideRecord(TABLE_AUDIT);
    gr.initialize();
    gr.setValue('user',           userId);
    gr.setValue('date',           date);
    gr.setValue('previous_shift', prevShift || '');
    gr.setValue('new_shift',      newShift  || '');
    gr.setValue('reason',         reason);
    gr.setValue('changed_by',     USER_ID);
    gr.setValue('changed_on',     new GlideDateTime());
    gr.insert();
  }


  // ============================================================ //
  // Reads                                                        //
  // ============================================================ //

  function loadReportees() {
    var rows = [];
    var gr = new GlideRecord('sys_user');
    gr.addQuery(MANAGER_FIELD, USER_ID);
    gr.addQuery('active', true);
    gr.orderBy('name');
    gr.query();
    while (gr.next()) {
      var nm = gr.getValue('name') || gr.getValue('user_name') || '';
      rows.push({
        userId:     gr.getUniqueValue(),
        name:       nm,
        initials:   initialsOf(nm),
        employeeId: gr.getValue('employee_number') || '',
        title:      gr.getValue('title') || ''
      });
    }
    return rows;
  }

  /**
   * The catalogue as the client needs it — chip colours, names, grouping.
   *
   * Rates are stripped rather than hidden when show_pay_amounts is off: a
   * manager who may not see money must not receive it on `data` either.
   */
  function projectCatalogue(rows) {
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      out.push({
        sys_id:       r.sys_id,
        name:         r.name,
        description:  r.description,
        color_hex:    r.color_hex,
        day_category: r.day_category,
        rate:         SHOW_PAY ? r.rate : null,
        currency:     r.currency
      });
    }
    return out;
  }

  function loadQueueInto(out, y, m) {
    out.rows = [];
    out.counts = { submitted: 0, approved: 0, rejected: 0, notSubmitted: 0, all: 0 };
    out.totals = null;
    var pending = {}, approved = {};
    out.weekdaysInMonth = weekdaysIn(y, m);

    if (!reportees.length) {
      if (SHOW_PAY) out.totals = queueTotals(pending, approved);
      return;
    }

    var ids = [];
    for (var i = 0; i < reportees.length; i++) ids.push(reportees[i].userId);
    var idList = ids.join(',');

    var timesheets = readTimesheets(idList, y, m);
    var summaries  = readSummaries(idList, y, m);
    var coverage   = readCoverage(idList, y, m);
    var corrected  = readCorrectionCounts(idList, y, m);
    var reminders  = REMINDERS_ON ? readReminders(idList, y, m) : {};
    var overdue    = overdueDays(y, m);
    var today      = todayKey();

    for (var r = 0; r < reportees.length; r++) {
      var rep = reportees[r];
      var ts  = timesheets[rep.userId] || null;
      var sum = summaries[rep.userId]  || { mix: [], totalShifts: 0, money: {} };
      var cov = coverage[rep.userId]   || { weekdaysLogged: 0 };

      var status = ts ? ts.status : '';
      var row = {
        userId:         rep.userId,
        name:           rep.name,
        initials:       rep.initials,
        employeeId:     rep.employeeId,
        status:         status,
        statusLabel:    statusLabel(status),
        submittedOn:    ts ? ts.submittedOn : '',
        submittedRaw:   ts ? ts.submittedRaw : '',
        approver:       ts ? ts.approver : '',
        actionedOn:     ts ? ts.actionedOn : '',
        managerComment: ts ? ts.managerComment : '',
        mix:            sum.mix,
        totalShifts:    sum.totalShifts,
        weekdaysLogged: cov.weekdaysLogged,
        correctionCount: corrected[rep.userId] || 0,
        // Only a submitted timesheet is actionable — BR-M1.
        canAction:      status === 'submitted'
      };
      if (SHOW_PAY) row.totalAmounts = moneyList(sum.money);

      // Late = nothing with the manager to decide: never submitted, or rejected
      // and back with the employee. Those are the people a reminder is for.
      row.canRemind = REMINDERS_ON && (status === '' || status === 'rejected');
      if (row.canRemind) {
        var rem = reminders[rep.userId] || null;
        row.daysOverdue    = overdue;
        row.lastReminder   = rem ? rem.display : '';
        row.remindedToday  = !!(rem && rem.raw.substring(0, 10) === today);
      }
      out.rows.push(row);

      out.counts.all++;
      if (status === 'submitted')      out.counts.submitted++;
      else if (status === 'approved')  out.counts.approved++;
      else if (status === 'rejected')  out.counts.rejected++;
      else                             out.counts.notSubmitted++;

      if (SHOW_PAY) {
        if (status === 'submitted')     addBag(pending,  sum.money);
        else if (status === 'approved') addBag(approved, sum.money);
      }
    }

    if (SHOW_PAY) out.totals = queueTotals(pending, approved);
  }

  function queueTotals(pending, approved) {
    return { pendingAmounts: moneyList(pending), approvedAmounts: moneyList(approved) };
  }

  function moneyList(bag) { return MONEY.toList(bag, ZERO_CURRENCY); }

  /** Fold one per-currency bag into another, currency by currency. */
  function addBag(into, from) {
    for (var code in from) MONEY.add(into, code, from[code]);
  }

  function readTimesheets(idList, y, m) {
    var map = {};
    var gr = new GlideRecord(TABLE_LOCK);
    gr.addQuery('u_user', 'IN', idList);
    gr.addQuery('u_year',  y);
    gr.addQuery('u_month', m + 1);
    gr.query();
    while (gr.next()) {
      map[gr.getValue('u_user')] = {
        sysId:          gr.getUniqueValue(),
        // Rows written before the status column existed read empty; their mere
        // presence used to mean "submitted", so that is what they become.
        status:         gr.getValue('status') || 'submitted',
        submittedOn:    gr.getDisplayValue('u_submitted_on') || '',
        // Stored GMT 'YYYY-MM-DD hh:mm:ss': the display value follows the user's
        // date format and does not sort, this does. Used only to order the queue.
        submittedRaw:   gr.getValue('u_submitted_on') || '',
        approver:       gr.getDisplayValue('approver') || '',
        actionedOn:     gr.getDisplayValue('actioned_on') || '',
        managerComment: gr.getValue('manager_comment') || ''
      };
    }
    return map;
  }

  /**
   * Monthly aggregates, one query for the whole team.
   *
   * This is the payroll truth: u_rate_snapshot / u_amount were frozen when the
   * month was aggregated, so a catalogue rate change afterwards cannot silently
   * move what the manager is approving.
   */
  function readSummaries(idList, y, m) {
    var map = {};
    var gr = new GlideRecord(TABLE_SUM);
    gr.addQuery('u_user', 'IN', idList);
    gr.addQuery('u_period_type', 'month');
    gr.addQuery('u_year',  y);
    gr.addQuery('u_month', m + 1);
    gr.query();
    while (gr.next()) {
      var uid = gr.getValue('u_user');
      if (!map[uid]) map[uid] = { mix: [], totalShifts: 0, money: {} };
      var bucket  = map[uid];
      var shiftId = gr.getValue('u_shift_type');
      var cat     = catalogById[shiftId] || {};
      var count   = parseInt(gr.getValue('u_count'), 10) || 0;
      var amount  = parseFloat(gr.getValue('u_amount')) || 0;

      var entry = {
        shiftId:   shiftId,
        name:      cat.name || '(removed shift type)',
        color_hex: cat.color_hex || '',
        count:     count
      };
      if (SHOW_PAY) {
        entry.rate     = gr.getValue('u_rate_snapshot') || '0';
        entry.amount   = amount;
        entry.currency = gr.getValue('u_currency') || '';
      }
      bucket.mix.push(entry);
      bucket.totalShifts += count;
      if (SHOW_PAY) MONEY.add(bucket.money, entry.currency, amount);
    }

    // Present the mix in catalogue order so every row's chips line up.
    for (var uid2 in map) map[uid2].mix.sort(byCatalogueOrder);
    return map;
  }

  /**
   * Weekday coverage — "has this person actually filled the month in".
   *
   * One bounded query for the whole team for one month, not a scan per user.
   * It cannot come from the summary, which counts every shift including weekend
   * on-call and so overstates weekday coverage.
   */
  function readCoverage(idList, y, m) {
    var map = {};
    var from = y + '-' + pad(m + 1) + '-01';
    var to   = y + '-' + pad(m + 1) + '-' + pad(daysInMonth(y, m));
    var gr = new GlideRecord(TABLE_DAY);
    gr.addQuery('u_user', 'IN', idList);
    gr.addQuery('u_date', '>=', from);
    gr.addQuery('u_date', '<=', to);
    gr.query();
    while (gr.next()) {
      var uid = gr.getValue('u_user');
      if (!map[uid]) map[uid] = { weekdaysLogged: 0 };
      if (!isWeekend(gr.getValue('u_date'))) map[uid].weekdaysLogged++;
    }
    return map;
  }

  /** How many manager corrections touch each reportee's month, one grouped read. */
  function readCorrectionCounts(idList, y, m) {
    var map = {};
    var from = y + '-' + pad(m + 1) + '-01';
    var to   = y + '-' + pad(m + 1) + '-' + pad(daysInMonth(y, m));
    var gr = new GlideRecord(TABLE_AUDIT);
    gr.addQuery('user', 'IN', idList);
    gr.addQuery('date', '>=', from);
    gr.addQuery('date', '<=', to);
    gr.query();
    while (gr.next()) {
      var uid = gr.getValue('user');
      map[uid] = (map[uid] || 0) + 1;
    }
    return map;
  }

  // ───── Review flags (advisory) ────────────────────────────────────────────
  // Things a manager would otherwise have to spot by eye, each with the evidence
  // that raised it. They are information only: nothing here is read by approve,
  // reject or any other write, and a flagged month can be approved as it stands.
  //
  // What counts as on-call, and as a day off, comes from the catalogue columns
  // (allow_weekday / allow_weekend_holiday / day_category), never from a name.

  /** "Fri 14" for a YYYY-MM-DD key. */
  function dayLabel(key) {
    var DOW_SHORT = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    var d = new Date(Date.UTC(parseInt(key.substring(0, 4), 10),
                              parseInt(key.substring(5, 7), 10) - 1,
                              parseInt(key.substring(8, 10), 10)));
    return DOW_SHORT[d.getUTCDay()] + ' ' + parseInt(key.substring(8, 10), 10);
  }

  function shortDate(key) {
    var MONTH_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    return parseInt(key.substring(8, 10), 10) + ' ' + MONTH_SHORT[parseInt(key.substring(5, 7), 10) - 1];
  }

  function dayAfter(key) {
    var d = new Date(Date.UTC(parseInt(key.substring(0, 4), 10),
                              parseInt(key.substring(5, 7), 10) - 1,
                              parseInt(key.substring(8, 10), 10) + 1));
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }

  // Allowed at weekends/holidays but not on weekdays: that is what makes a shift on-call.
  function isOnCall(cat) { return !!cat && cat.allow_weekend_holiday && !cat.allow_weekday; }

  // A shift of a type that has since been removed is not known to be a day off,
  // so it counts as worked rather than quietly breaking a run.
  function isWorked(cat) { return !cat || cat.day_category !== 'off'; }

  function onCallFlag(keys, days) {
    var hits = [];
    for (var i = 0; i < keys.length; i++) {
      if (isOnCall(catalogById[days[keys[i]].shiftId])) hits.push(keys[i]);
    }
    if (hits.length < FLAG_ONCALL_DAYS) return null;
    var shown = [];
    for (var j = 0; j < hits.length && j < 8; j++) shown.push(parseInt(hits[j].substring(8, 10), 10));
    return {
      kind: 'oncall',
      title: 'Many on-call days',
      evidence: hits.length + ' on-call days this month (' + shown.join(', ') +
                (hits.length > 8 ? ', …' : '') + '). Flagged at ' + FLAG_ONCALL_DAYS + ' or more.'
    };
  }

  // The longest unbroken stretch of worked calendar days inside the month. It does
  // not look across the month boundary: the detail only holds this month's days.
  function longRunFlag(keys, days) {
    var best = 0, bestStart = '', bestEnd = '';
    var len = 0, start = '', prev = '';
    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      if (!isWorked(catalogById[days[key].shiftId])) { prev = ''; len = 0; continue; }
      if (prev && dayAfter(prev) === key) len++;
      else { len = 1; start = key; }
      prev = key;
      if (len > best) { best = len; bestStart = start; bestEnd = key; }
    }
    if (best < FLAG_MAX_RUN_DAYS) return null;
    return {
      kind: 'run',
      title: 'Long run without a day off',
      evidence: best + ' days in a row, ' + shortDate(bestStart) + ' to ' + shortDate(bestEnd) +
                '. Flagged at ' + FLAG_MAX_RUN_DAYS + ' or more, counted within this month.'
    };
  }

  // Cost against the trailing average, by ShiftPayVariance: the same comparison
  // the payroll variance report makes, on the same snapshotted month rows, with
  // week rows left out and currencies never added. Pay is withheld from the
  // browser when show_pay_amounts is off, so this flag does not exist then.
  function costFlag(userId, y, m) {
    var curIdx = y * 12 + m;
    var rows = [];
    var gr = new GlideRecord(TABLE_SUM);
    gr.addQuery('u_user', userId);
    gr.addQuery('u_period_type', 'month');
    gr.addQuery('u_year', '>=', y - 1);
    gr.query();
    while (gr.next()) {
      var ry = parseInt(gr.getValue('u_year'), 10);
      var rm = parseInt(gr.getValue('u_month'), 10);          // stored 1-indexed
      var idx = ry * 12 + (rm - 1);
      if (idx > curIdx) continue;                              // nothing after the month under review
      rows.push({ userId: userId, periodType: 'month', year: ry, month: rm,
                  currency: gr.getValue('u_currency') || '',
                  amount: parseFloat(gr.getValue('u_amount')) || 0 });
    }
    var result = new ShiftPayVariance({
      baselineMonths: FLAG_BASELINE_MONTHS,
      threshold:      FLAG_COST_PCT / 100
    }).compute(rows);

    var parts = [];
    for (var i = 0; i < result.rows.length; i++) {
      var r = result.rows[i];
      if (r.year !== y || r.month !== m + 1 || r.status !== 'increase') continue;
      parts.push((r.currency ? r.currency + ' ' : '') + Math.round(r.current) + ' against an average of ' +
                 (r.currency ? r.currency + ' ' : '') + Math.round(r.baseline) +
                 (r.variancePct === null ? '' : ' (+' + Math.round(r.variancePct * 100) + '%)') +
                 ' over the ' + r.baselineMonths + ' prior month' + (r.baselineMonths === 1 ? '' : 's'));
    }
    if (!parts.length) return null;
    return {
      kind: 'cost',
      title: 'Cost well above the usual',
      evidence: parts.join('; ') + '. Flagged at +' + FLAG_COST_PCT + '% or more.'
    };
  }

  function reviewFlags(userId, y, m, detail) {
    var days = detail.days || {};
    var keys = Object.keys(days).sort();
    var flags = [];
    var cost = SHOW_PAY ? costFlag(userId, y, m) : null;
    var oc   = onCallFlag(keys, days);
    var run  = longRunFlag(keys, days);
    if (cost) flags.push(cost);
    if (oc)   flags.push(oc);
    if (run)  flags.push(run);
    return flags;
  }

  /**
   * Everything behind the Review button for one reportee-month.
   *
   * Read-only. The money here is the same snapshot the queue shows — weekly
   * rows come from the summary table too, so the weekly split and the monthly
   * total cannot disagree with each other or with what gets exported.
   */
  function readDetail(userId, y, m) {
    var rep = null;
    for (var i = 0; i < reportees.length; i++) {
      if (reportees[i].userId === userId) { rep = reportees[i]; break; }
    }
    if (!rep) return null;

    var ts = readTimesheets(userId, y, m)[userId] || null;
    var status = ts ? ts.status : '';

    var detail = {
      userId:         rep.userId,
      name:           rep.name,
      initials:       rep.initials,
      employeeId:     rep.employeeId,
      year:           y,
      month:          m,
      monthLabel:     monthLabel(y, m),
      status:         status,
      statusLabel:    statusLabel(status),
      submittedOn:    ts ? ts.submittedOn : '',
      approver:       ts ? ts.approver : '',
      actionedOn:     ts ? ts.actionedOn : '',
      managerComment: ts ? ts.managerComment : '',
      canAction:      status === 'submitted',
      // Day corrections are limited to a submitted month, same rule as actioning.
      canEditDays:    status === 'submitted',
      weekdaysInMonth: weekdaysIn(y, m),
      weekdaysLogged:  0,
      days:     {},
      comments: [],
      ledger:   [],
      weeks:    [],
      changes:  [],
      corrected: {},
      // What this employee could legally log on each day of the month — the
      // reportee's own entitlement windows, not the manager's. The correction
      // dropdown filters on this; the server re-checks it on the write.
      allowedShifts: rulesFor(userId).allowedForMonth(y, m)
    };

    // ── day entries + the employee's own comments ──
    var from = y + '-' + pad(m + 1) + '-01';
    var to   = y + '-' + pad(m + 1) + '-' + pad(daysInMonth(y, m));
    var gr = new GlideRecord(TABLE_DAY);
    gr.addQuery('u_user', userId);
    gr.addQuery('u_date', '>=', from);
    gr.addQuery('u_date', '<=', to);
    gr.orderBy('u_date');
    gr.query();
    while (gr.next()) {
      var dk      = gr.getValue('u_date');
      var shiftId = gr.getValue('u_shift_type');
      var cat     = catalogById[shiftId] || {};
      detail.days[dk] = {
        shiftId:   shiftId,
        name:      cat.name || '(removed)',
        color_hex: cat.color_hex || '',
        comment:   gr.getValue('u_comment') || ''
      };
      if (!isWeekend(dk)) detail.weekdaysLogged++;
      var cmt = gr.getValue('u_comment');
      if (cmt) detail.comments.push({ date: dk, text: cmt });
    }

    // ── monthly ledger: count x snapshot rate = amount, per shift type ──
    var monthly = readSummaries(userId, y, m)[userId];
    if (monthly) {
      detail.ledger      = monthly.mix;
      detail.totalShifts = monthly.totalShifts;
      if (SHOW_PAY) detail.totalAmounts = moneyList(monthly.money);
    } else {
      detail.totalShifts = 0;
      if (SHOW_PAY) detail.totalAmounts = moneyList({});
    }

    // ── weekly split, from the same snapshotted summary rows ──
    var wk = new GlideRecord(TABLE_SUM);
    wk.addQuery('u_user', userId);
    wk.addQuery('u_period_type', 'week');
    wk.addQuery('u_year',  y);
    wk.addQuery('u_month', m + 1);
    wk.orderBy('u_period_start');
    wk.query();
    var weekMap = {}, weekOrder = [];
    while (wk.next()) {
      var ps = wk.getValue('u_period_start');
      if (!weekMap[ps]) {
        weekMap[ps] = { periodStart: ps, count: 0, money: {} };
        weekOrder.push(ps);
      }
      weekMap[ps].count += parseInt(wk.getValue('u_count'), 10) || 0;
      if (SHOW_PAY) MONEY.add(weekMap[ps].money, wk.getValue('u_currency'), wk.getValue('u_amount'));
    }
    for (var w = 0; w < weekOrder.length; w++) {
      var row = weekMap[weekOrder[w]];
      row.amounts = SHOW_PAY ? moneyList(row.money) : null;
      delete row.money;
      detail.weeks.push(row);
    }

    // ── manager corrections already made to this month ──
    var au = new GlideRecord(TABLE_AUDIT);
    au.addQuery('user', userId);
    au.addQuery('date', '>=', from);
    au.addQuery('date', '<=', to);
    au.orderByDesc('changed_on');
    au.query();
    while (au.next()) {
      var pv = catalogById[au.getValue('previous_shift')] || {};
      var nv = catalogById[au.getValue('new_shift')]      || {};
      var cd = au.getValue('date');
      var change = {
        date:      cd,
        label:     dayLabel(cd),
        fromName:  pv.name || '(empty)',
        fromColor: pv.color_hex || '',
        toName:    nv.name || '(cleared)',
        toColor:   nv.color_hex || '',
        reason:    au.getValue('reason') || '',
        changedBy: au.getDisplayValue('changed_by') || '',
        changedOn: au.getDisplayValue('changed_on') || ''
      };
      detail.changes.push(change);
      // changes run newest first, so the first one seen for a day is its latest
      if (!detail.corrected[cd]) detail.corrected[cd] = change;
    }

    // Advisory only: computed for display and read by nothing that writes.
    detail.flags = reviewFlags(userId, y, m, detail);

    return detail;
  }

  /**
   * Every decision THIS manager has made, newest first, across all months.
   *
   * Scoped by `approver = me` rather than by the current reportee list, because
   * this is a log of what I did, not a view of who reports to me today — a
   * decision does not stop being mine when someone changes team. That also
   * means it needs no reportee gate: the query cannot return anyone else's
   * decisions.
   *
   * One page of HISTORY_LIMIT rows starting at input.offset, with the true
   * match count in data.historyMeta so the screen can say "Showing 100 of 240"
   * instead of silently dropping the older ones. Optional input.from / input.to
   * ('YYYY-MM', on the timesheet's month) and input.decision narrow the set.
   *
   * HONEST LIMITATION, inherited from keeping approval state on the timesheet
   * row: `submitMonth` clears approver/actioned_on/manager_comment when an
   * employee resubmits after a rejection. So a rejection that has since been
   * fixed and resubmitted is no longer here — this shows decisions that still
   * stand, not every decision ever taken. Retaining superseded rounds needs a
   * separate history table, which was explicitly traded away.
   */
  function readHistory(inp) {
    var rows = [];
    inp = inp || {};

    // Filters are requests, validated here. `approver = me` below is never
    // relaxed by any of them, so a crafted payload still cannot see another
    // manager's decisions. The month range is on the timesheet's month, not on
    // when it was decided, and is applied in the loop because u_year and
    // u_month are separate columns with no single comparable value to query.
    var from = ymIndex(inp.from), to = ymIndex(inp.to);
    if (from !== null && to !== null && from > to) { var swap = from; from = to; to = swap; }
    var decision = (inp.decision === 'approved' || inp.decision === 'rejected') ? inp.decision : '';
    var offset = Math.max(0, parseInt(inp.offset, 10) || 0);

    var gr = new GlideRecord(TABLE_LOCK);
    gr.addQuery('approver', USER_ID);
    gr.addQuery('status', 'IN', decision || 'approved,rejected');
    gr.orderByDesc('actioned_on');
    gr.query();

    // Walk every match so the total is honest, but build only one page of rows.
    var total = 0;
    var userIds = {};
    while (gr.next()) {
      var uid = gr.getValue('u_user');
      var y   = parseInt(gr.getValue('u_year'), 10);
      var m   = parseInt(gr.getValue('u_month'), 10) - 1;   // stored 1-indexed
      var ym  = y * 12 + m;
      if ((from !== null && ym < from) || (to !== null && ym > to)) continue;
      total++;
      if (total <= offset || rows.length >= HISTORY_LIMIT) continue;
      userIds[uid] = true;
      rows.push({
        userId:         uid,
        year:           y,
        month:          m,
        monthLabel:     monthLabel(y, m),
        status:         gr.getValue('status'),
        statusLabel:    statusLabel(gr.getValue('status')),
        submittedOn:    gr.getDisplayValue('u_submitted_on') || '',
        actionedOn:     gr.getDisplayValue('actioned_on') || '',
        managerComment: gr.getValue('manager_comment') || ''
      });
    }
    data.historyMeta = {
      total:    total,
      offset:   offset,
      pageSize: HISTORY_LIMIT,
      hasMore:  offset + rows.length < total
    };
    if (!rows.length) return rows;

    var people  = readPeople(userIds);
    var totals  = readHistoryTotals(userIds, rows);
    for (var i = 0; i < rows.length; i++) {
      var p = people[rows[i].userId] || { name: '(unknown user)', initials: '?', employeeId: '' };
      rows[i].name       = p.name;
      rows[i].initials   = p.initials;
      rows[i].employeeId = p.employeeId;
      var t = totals[periodKey(rows[i].userId, rows[i].year, rows[i].month)] ||
              { totalShifts: 0, money: {} };
      rows[i].totalShifts = t.totalShifts;
      if (SHOW_PAY) rows[i].totalAmounts = moneyList(t.money);
    }
    return rows;
  }

  /**
   * Names for the users in the history, in one query.
   *
   * Read from sys_user directly rather than from `reportees`: someone actioned
   * two years ago may not report here any more, and their row should still say
   * who they are instead of "(unknown user)".
   */
  function readPeople(userIdSet) {
    var ids = [];
    for (var k in userIdSet) ids.push(k);
    var map = {};
    if (!ids.length) return map;
    var gr = new GlideRecord('sys_user');
    gr.addQuery('sys_id', 'IN', ids.join(','));
    gr.query();
    while (gr.next()) {
      var nm = gr.getValue('name') || gr.getValue('user_name') || '';
      map[gr.getUniqueValue()] = {
        name:       nm,
        initials:   initialsOf(nm),
        employeeId: gr.getValue('employee_number') || ''
      };
    }
    return map;
  }

  /**
   * Monthly totals for every period in the history, in one query rather than
   * one per row. Over-fetches a little (all months for those users) and
   * discards what no history row asked for — cheaper than N queries, and the
   * history is capped at HISTORY_LIMIT rows anyway.
   */
  function readHistoryTotals(userIdSet, rows) {
    var wanted = {};
    for (var i = 0; i < rows.length; i++) {
      wanted[periodKey(rows[i].userId, rows[i].year, rows[i].month)] = true;
    }
    var ids = [];
    for (var k in userIdSet) ids.push(k);

    var map = {};
    var gr = new GlideRecord(TABLE_SUM);
    gr.addQuery('u_user', 'IN', ids.join(','));
    gr.addQuery('u_period_type', 'month');
    gr.query();
    while (gr.next()) {
      var key = periodKey(gr.getValue('u_user'),
                          parseInt(gr.getValue('u_year'), 10),
                          parseInt(gr.getValue('u_month'), 10) - 1);
      if (!wanted[key]) continue;
      if (!map[key]) map[key] = { totalShifts: 0, money: {} };
      map[key].totalShifts += parseInt(gr.getValue('u_count'), 10) || 0;
      if (SHOW_PAY) MONEY.add(map[key].money, gr.getValue('u_currency'), gr.getValue('u_amount'));
    }
    return map;
  }

  function periodKey(userId, y, m) { return userId + '|' + y + '|' + m; }

  // ── Reminders ────────────────────────────────────────────────────────────

  /** 'YYYY-MM' (1-indexed month). A string, so the 0/1-index trap cannot bite the log. */
  function periodOf(y, m) { return y + '-' + pad(m + 1); }

  /** Today as 'YYYY-MM-DD' in the platform's stored (GMT) time. */
  function todayKey() { return new GlideDateTime().toString().substring(0, 10); }

  /**
   * Whole days past the submission deadline (month end + the window), never
   * negative: a month still inside its window, or not yet over, is 0 days late.
   */
  function overdueDays(y, m) {
    var t = todayKey().split('-');
    var todayMs = Date.UTC(parseInt(t[0], 10), parseInt(t[1], 10) - 1, parseInt(t[2], 10));
    var deadlineMs = Date.UTC(y, m, daysInMonth(y, m)) + SUBMIT_WINDOW_DAYS * 86400000;
    return Math.max(0, Math.floor((todayMs - deadlineMs) / 86400000));
  }

  /** Latest reminder per user for the month, one query for the team. */
  function readReminders(idList, y, m) {
    var map = {};
    var gr = new GlideRecord(TABLE_REMIND);
    gr.addQuery('user', 'IN', idList);
    gr.addQuery('period', periodOf(y, m));
    gr.orderByDesc('sent_on');
    gr.query();
    while (gr.next()) {
      var uid = gr.getValue('user');
      if (map[uid]) continue;   // newest first, so the first seen is the latest
      map[uid] = { raw: gr.getValue('sent_on') || '', display: gr.getDisplayValue('sent_on') || '' };
    }
    return map;
  }

  /** 'YYYY-MM' (1-indexed, as people write it) to a comparable month number, or null. */
  function ymIndex(v) {
    var p = ('' + (v === undefined || v === null ? '' : v)).split('-');
    if (p.length !== 2) return null;
    var y = parseInt(p[0], 10), mo = parseInt(p[1], 10);
    return (y >= 2000 && y <= 2100 && mo >= 1 && mo <= 12) ? y * 12 + (mo - 1) : null;
  }

  function byCatalogueOrder(a, b) {
    var an = (a.name || '').toLowerCase();
    var bn = (b.name || '').toLowerCase();
    if (an < bn) return -1;
    if (an > bn) return 1;
    return 0;
  }


  // ============================================================ //
  // Utilities                                                    //
  // ============================================================ //

  function statusLabel(status) {
    if (status === 'submitted') return 'Submitted';
    if (status === 'approved')  return 'Approved';
    if (status === 'rejected')  return 'Rejected';
    return 'Not submitted';
  }

  function initialsOf(name) {
    if (!name) return '?';
    var parts = name.replace(/\s+/g, ' ').split(' ');
    var first = parts[0] ? parts[0].charAt(0) : '';
    var last  = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
    return (first + last).toUpperCase() || '?';
  }

  function isWeekend(dateKey) {
    if (!dateKey) return false;
    var p = dateKey.split('-');
    var dow = new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10)).getDay();
    return dow === 0 || dow === 6;
  }

  /**
   * Is 'YYYY-MM-DD' a real date inside the given month?
   *
   * Parsed rather than string-prefixed so '2026-08-99' cannot pass. Dates are
   * compared as strings everywhere else in ShiftPay; this is the one place the
   * value arrives from the browser and has to be proved well-formed first.
   */
  function isDateInMonth(dateKey, y, m) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey || '')) return false;
    var p = dateKey.split('-');
    var yy = parseInt(p[0], 10), mm = parseInt(p[1], 10), dd = parseInt(p[2], 10);
    if (yy !== y || mm !== m + 1) return false;
    return dd >= 1 && dd <= daysInMonth(y, m);
  }

  function weekdaysIn(y, m) {
    var n = 0, dim = daysInMonth(y, m);
    for (var d = 1; d <= dim; d++) {
      var dow = new Date(y, m, d).getDay();
      if (dow !== 0 && dow !== 6) n++;
    }
    return n;
  }

  function monthLabel(y, m) {
    var names = ['January', 'February', 'March', 'April', 'May', 'June',
                 'July', 'August', 'September', 'October', 'November', 'December'];
    return names[m] + ' ' + y;
  }

  /**
   * Why a rejection reason is not acceptable, or '' when it is. Blank and
   * whitespace-only are refused, and so is anything past the column's length,
   * which the platform would otherwise truncate without a word.
   */
  function reasonError(raw) {
    var t = trim(raw);
    if (!t) return 'A reason is required to reject a timesheet.';
    if (t.length > COMMENT_MAX) {
      return 'The reason is too long (' + t.length + ' of ' + COMMENT_MAX + ' characters).';
    }
    return '';
  }

  function trim(s) {
    if (s === null || s === undefined) return '';
    return ('' + s).replace(/^\s+|\s+$/g, '');
  }

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function daysInMonth(y, m) { return new Date(y, m + 1, 0).getDate(); }

})();
