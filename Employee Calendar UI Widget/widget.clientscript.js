api.controller = function ($scope, $element, $timeout) {
  /** @type {Object} the widget controller alias — matches `c` in template */
  var c = this;

  // ───── Shift type catalogue ───────────────────────────────────────────────
  // All shift semantics are data-driven: colour comes from the catalogue's
  // color_hex field and the UI group from its day_category field. The pale
  // "soft" tint is derived from the main colour (no separate stored value).
  var NEUTRAL_COLOR = '#64748B';

  // Labels keyed by the stable category codes (not by display name).
  var GROUP_LABELS = {
    'regular': 'Regular shifts',
    'off':     'Off / Not eligible',
    'holiday': 'Holiday work (weekend or declared holiday)'
  };
  // Fixed display order of the category groups.
  var GROUP_ORDER = ['regular', 'off', 'holiday'];

  // Lighten a #rrggbb hex toward white by `amount` (0–1) for cell backgrounds.
  function softTint(hex, amount) {
    var m = /^#?([0-9a-fA-F]{6})$/.exec(hex || '');
    if (!m) return '#E5E7EB';
    var n = parseInt(m[1], 16);
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.round(r + (255 - r) * amount);
    g = Math.round(g + (255 - g) * amount);
    b = Math.round(b + (255 - b) * amount);
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  // WCAG relative luminance of a #rrggbb colour (0 black – 1 white).
  function luminance(hex) {
    var m = /^#?([0-9a-fA-F]{6})$/.exec(hex || '');
    if (!m) return 0;
    var n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(function (v) {
      v = v / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    }).reduce(function (sum, v, i) { return sum + v * [0.2126, 0.7152, 0.0722][i]; }, 0);
  }

  // White text, unless the chip colour is light enough that dark text reads
  // better. 0.179 is the point where white and near-black have equal contrast.
  // color_hex is free data, so a pale catalogue colour must not give unreadable chips.
  function chipTextColor(hex) {
    return luminance(hex) > 0.179 ? '#111827' : '#FFFFFF';
  }

  function buildShiftTypes(catalogue) {
    if (!catalogue || !catalogue.length) return;
    c.shiftTypes    = {};
    c.shiftTypeList = [];
    catalogue.forEach(function (row) {
      var color = row.color_hex || NEUTRAL_COLOR;
      var entry = {
        key:       row.sys_id,
        name:      row.name,
        label:     row.description || row.name,
        short:     row.name,
        // null when the server withheld pay (show_pay_amounts off)
        rate:      row.rate === undefined ? null : (Number(row.rate) || 0),
        currency:  row.currency || '',
        color:     color,
        colorSoft: softTint(color, 0.88),
        textColor: chipTextColor(color),
        group:     row.day_category || 'other',
        ocRole:    row.oc_role || 'none'
      };
      c.shiftTypes[row.sys_id] = entry;
      c.shiftTypeList.push(entry);
    });
    buildLegendGroups();
  }

  function buildLegendGroups() {
    var groups = [];
    GROUP_ORDER.forEach(function (cat) {
      var items = c.shiftTypeList.filter(function (t) { return t.group === cat; });
      if (items.length) groups.push({ title: GROUP_LABELS[cat], items: items });
    });
    c.legendGroups = groups;
  }

  function buildGroupedDropdownList(dateKey) {
    var groups = [];
    GROUP_ORDER.forEach(function (cat) {
      var items = c.shiftTypeList.filter(function (t) {
        return t.group === cat && c.isAllowed(t.key, dateKey);
      });
      if (items.length) groups.push({ title: GROUP_LABELS[cat], items: items });
    });
    c.groupedDropdownList = groups;
  }

  c.shiftTypes          = {};
  c.shiftTypeList       = [];
  c.legendGroups        = [];
  buildShiftTypes(c.data.shiftCatalogue);

  // ───── Bootstrap from server ──────────────────────────────────────────────
  // c.data is populated by the server script:
  //   data.year             (number)
  //   data.month            (number, 0-indexed)
  //   data.todayKey         'YYYY-MM-DD'
  //   data.entries          { 'YYYY-MM-DD': sys_id }
  //   data.comments         { 'YYYY-MM-DD': string }
  //   data.locked           boolean — true when the month cannot be edited
  //   data.submittedOn      display date for lock note
  //   data.status           '' | 'submitted' | 'approved' | 'rejected'
  //   data.managerComment   manager's reason — always set when status is rejected
  //   data.approver         display name of the manager who actioned it
  //   data.actionedOn       display date of that decision
  //   data.shiftCatalogue   [{sys_id, name, description, rate, currency, color_hex,
  //                            oc_role, allow_weekday, allow_weekend_holiday, day_category}]
  //   data.allowedShifts    { 'YYYY-MM-DD': [sys_id, ...] }
  //   data.configError      string — non-empty when the catalogue is misconfigured
  //   data.holidayNames     { 'YYYY-MM-DD': 'Diwali' } for the displayed month
  //   data.holidayConfigError string — why no holidays are known ('' when fine)
  //   data.lastMonthYear, data.lastMonthMonth, data.lastMonthEntries, data.lastMonthSubmitted
  function patchMapsFromData() {
    c.entries       = c.data.entries       || {};
    c.allowedShifts = c.data.allowedShifts || {};
    c.holidayNames  = c.data.holidayNames  || {};
    c.comments      = c.data.comments      || {};
  }

  c.entries       = c.data.entries  || {};
  c.comments      = c.data.comments || {};
  c.locked        = !!c.data.locked;
  c.submittedOn   = c.data.submittedOn || '';
  c.year          = c.data.year;
  c.month         = c.data.month;
  c.allowedShifts = c.data.allowedShifts || {};
  c.holidayNames  = c.data.holidayNames  || {};
  applyApprovalState(c.data);

  // ───── UI state ───────────────────────────────────────────────────────────
  c.bulkMode            = false;
  c.lastSelectedKey     = null;
  c.selected            = {};      // map<dateKey, true>
  c.openCellKey         = null;
  c.openDate            = null;
  c.draftShift          = null;
  c.draftComment        = '';
  c.popoverStyle        = {};
  c.saving              = false;
  c.saveError           = '';
  c.loadError           = '';
  c.sessionExpired      = false;
  c.retries             = {};      // map<errorField, function> — repeats the failed action
  c.bulkError           = '';
  c.copyError           = '';
  c.submitError         = '';
  c.legendOpen          = false;
  c.dropdownOpen        = false;
  c.groupedDropdownList = [];

  // ───── Public API for the template ────────────────────────────────────────

  /** Returns true when sysId is selectable on the given dateKey. */
  c.isAllowed = function (sysId, dateKey) {
    var allowed = c.allowedShifts[dateKey];
    if (!allowed) return true;   // no server restriction data → show all
    return allowed.indexOf(sysId) !== -1;
  };

  c.toggleLegend = function () { c.legendOpen = !c.legendOpen; };

  // ───── Pay estimate ───────────────────────────────────────────────────────
  // data.pay exists only when show_pay_amounts is on:
  //   { month: [{currency, amount}], weeks: [{periodStart, amounts: [...]}] }
  var CURRENCY = { INR: '₹', USD: '$', GBP: '£', EUR: '€' };

  function groupDigits(n) {
    var neg = n < 0;
    var s = Math.abs(n).toString();
    if (s.length <= 3) return (neg ? '-' : '') + s;
    var rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    return (neg ? '-' : '') + rest + ',' + s.slice(-3);
  }

  /**
   * One amount in its own currency. A code with no symbol here is printed as
   * the code, and a missing one as a bare number, never as another currency.
   */
  c.money = function (amount, currency) {
    if (amount === null || amount === undefined) return '';
    var n = groupDigits(Math.round(Number(amount) || 0));
    if (!currency) return n;
    return CURRENCY[currency] ? CURRENCY[currency] + n : currency + ' ' + n;
  };

  /** A total: one subtotal per currency, side by side and never added. */
  c.moneyList = function (list) {
    if (!list) return '';
    return list.map(function (t) {
      var text = c.money(t.amount, t.currency);
      return (!t.currency && list.length > 1) ? text + ' (no currency)' : text;
    }).join(' + ');
  };

  /** Legend tooltip text; empty (so no tooltip) when the rate was withheld. */
  c.rateText = function (t) {
    if (!t || t.rate === null || t.rate === undefined) return '';
    return t.rate > 0 ? c.money(t.rate, t.currency) + ' per shift' : 'Unpaid';
  };

  function buildPay() {
    var p = c.data && c.data.pay;
    c.pay = null;
    if (!p) return;
    c.pay = {
      month: p.month,
      weeks: (p.weeks || []).map(function (w) {
        var t = w.periodStart.split('-');
        return {
          label:   'Week of ' + (+t[2]) + ' ' + SHORT_MONTHS[+t[1] - 1],
          amounts: w.amounts
        };
      })
    };
  }
  c.payWeeksOpen = false;
  c.togglePayWeeks = function () { c.payWeeksOpen = !c.payWeeksOpen; };

  // ───── CO entitlement panel ───────────────────────────────────────────────
  // data.entitlements: [{earningDate, windowEnd, daysLeft, consumed, consumedOn}],
  // oldest first; empty when the enable_co_entitlement option is off.
  c.coPanelOpen   = false;
  c.openEnts      = [];
  c.consumedEnts  = [];

  c.toggleCoPanel = function () { c.coPanelOpen = !c.coPanelOpen; };

  function buildEntitlements() {
    var list = c.data.entitlements || [];
    // Same idea as the landing page: a window ending within 3 days is expiring.
    var t = (c.data.todayKey || '').split('-');
    var lim = new Date(+t[0], +t[1] - 1, +t[2] + 3);
    var limitKey = dateKey(lim);
    c.openEnts = [];
    c.consumedEnts = [];
    list.forEach(function (e) {
      var row = {
        earningDate: e.earningDate,
        windowEnd:   e.windowEnd,
        daysLeft:    e.daysLeft,
        consumedOn:  e.consumedOn,
        expiringSoon: !e.consumed && e.windowEnd <= limitKey
      };
      (e.consumed ? c.consumedEnts : c.openEnts).push(row);
    });
    c.coPanelVisible = optionOn('enable_co_entitlement');
  }

  /**
   * The entitlement a consumes_co day will use: the earliest open window that
   * covers the date (matches the server's oldest-first rule), or the one the
   * day already consumed.
   */
  c.coEntitlementFor = function (dateKeyStr, shiftKey) {
    var t = c.shiftTypes[shiftKey];
    if (!t || t.ocRole !== 'consumes_co' || !c.coPanelVisible) return null;
    var i;
    for (i = 0; i < c.consumedEnts.length; i++) {
      if (c.consumedEnts[i].consumedOn === dateKeyStr) return c.consumedEnts[i];
    }
    for (i = 0; i < c.openEnts.length; i++) {
      var e = c.openEnts[i];
      if (e.earningDate < dateKeyStr && e.windowEnd >= dateKeyStr) return e;
    }
    return null;
  };

  c.selectDropdownShift = function (sysId) {
    c.draftShift   = sysId;
    c.dropdownOpen = false;
  };

  c.toggleBulk = function () {
    c.bulkMode = !c.bulkMode;
    c.selected = {};
    c.lastSelectedKey = null;
    c.openCellKey = null;
    c.recalc();
  };

  c.exitBulk = function () {
    c.bulkMode = false;
    c.selected = {};
    c.lastSelectedKey = null;
    c.recalc();
  };

  // ───── Month navigation ────────────────────────────────────────────────────
  // A month is compared as year*12+month so the bounds are one number each.
  // earliest_month / latest_month are 'YYYY-MM' strings; blank means no limit.
  function monthIdx(y, m) { return y * 12 + m; }

  function parseMonthOption(name) {
    var m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String((c.options && c.options[name]) || '').trim());
    return m ? monthIdx(Number(m[1]), Number(m[2]) - 1) : null;
  }

  c.minMonthIdx = parseMonthOption('earliest_month');
  c.maxMonthIdx = parseMonthOption('latest_month');

  c.monthInRange = function (y, m) {
    var i = monthIdx(y, m);
    return (c.minMonthIdx === null || i >= c.minMonthIdx) &&
           (c.maxMonthIdx === null || i <= c.maxMonthIdx);
  };

  // Navigation is off while any request is in flight: a second click would fire a
  // second loadMonth, and the two responses could land in either order.
  c.navBusy = function () { return !!c.saving; };

  c.canStep = function (delta) {
    var i = monthIdx(c.year, c.month) + delta;
    return !c.navBusy() && c.monthInRange(Math.floor(i / 12), ((i % 12) + 12) % 12);
  };

  c.changeMonth = function (delta) {
    var i = monthIdx(c.year, c.month) + delta;
    c.goToMonth(Math.floor(i / 12), ((i % 12) + 12) % 12);
  };

  c.goToMonth = function (y, m) {
    if (c.navBusy() || !c.monthInRange(y, m)) return;
    if (y === c.year && m === c.month) return;
    c.dismissToast();
    c.openCellKey = null;
    c.selected = {};
    c.bulkMode = false;
    c.copyError = '';
    c.bulkError = '';
    c.submitError = '';
    loadMonth(y, m);
  };

  // True from the moment a month is requested until its response (or failure)
  // lands; drives the skeleton grid. Cleared by the watch below because call()
  // already clears c.saving on every outcome.
  c.loadingMonth = false;
  $scope.$watch(function () { return c.saving; }, function (busy) {
    if (!busy) c.loadingMonth = false;
  });

  // ?month=YYYY-MM is read once at boot and rewritten after every successful
  // load, so a copied URL opens the same month. replaceState, not pushState:
  // stepping through months should not fill the back button.
  var MONTH_PARAM = 'month';

  function monthFromUrl() {
    try {
      var v = new URLSearchParams(window.location.search).get(MONTH_PARAM);
      var m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(v || '');
      return m ? { y: Number(m[1]), m: Number(m[2]) - 1 } : null;
    } catch (e) { return null; }
  }

  function syncUrl() {
    try {
      var p = new URLSearchParams(window.location.search);
      p.set(MONTH_PARAM, c.year + '-' + (c.month < 9 ? '0' : '') + (c.month + 1));
      window.history.replaceState(null, '', window.location.pathname + '?' + p.toString() + window.location.hash);
    } catch (e) { /* history API blocked (sandboxed frame): the URL just stays as it was */ }
  }

  function loadMonth(y, m) {
    c.loadingMonth = true;
    call('loadError', { action: 'loadMonth', year: y, month: m }, function () { loadMonth(y, m); }, function (r) {
      c.saving       = false;
      c.data         = r.data;
      c.year         = r.data.year;
      c.month        = r.data.month;
      c.comments     = r.data.comments || {};
      c.locked       = !!r.data.locked;
      c.submittedOn  = r.data.submittedOn || '';
      applyApprovalState(r.data);
      buildShiftTypes(r.data.shiftCatalogue);
      patchMapsFromData();
      c.refresh();
      syncUrl();
    });
  }

  c.isCurrentMonth = function () {
    var t = c.data && c.data.todayKey;
    return !!t && Number(t.slice(0, 4)) === c.year && Number(t.slice(5, 7)) - 1 === c.month;
  };

  // "Today" uses the server's date, not the browser clock, so it agrees with the
  // submission window and the highlighted cell.
  c.goToday = function () {
    var t = c.data.todayKey;
    c.pickerOpen = false;
    c.goToMonth(Number(t.slice(0, 4)), Number(t.slice(5, 7)) - 1);
  };

  // Month / year picker: a year stepper over twelve month buttons.
  c.pickerOpen = false;
  c.pickerYear = c.year;
  c.shortMonths = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

  c.togglePicker = function () {
    if (c.navBusy()) return;
    c.pickerOpen = !c.pickerOpen;
    c.pickerYear = c.year;
  };

  c.stepPickerYear = function (delta) {
    var y = c.pickerYear + delta;
    // allow the step only if some month of that year is reachable
    var any = false;
    for (var m = 0; m < 12; m++) if (c.monthInRange(y, m)) any = true;
    if (any) c.pickerYear = y;
  };

  c.pickMonth = function (m) {
    if (!c.monthInRange(c.pickerYear, m)) return;
    c.pickerOpen = false;
    c.goToMonth(c.pickerYear, m);
  };

  // ───── Bulk selection helpers ─────────────────────────────────────────────
  // Every helper works only on c.bulkDayKeys, so a day the server would refuse
  // can never be swept in by a range, a weekday chip or an invert.

  function toggleKey(key) {
    if (c.selected[key]) delete c.selected[key];
    else c.selected[key] = true;
    c.lastSelectedKey = key;
  }

  // Adds every eligible day between two keys (either order). Lexical compare is
  // safe on YYYY-MM-DD.
  function selectRange(fromKey, toKey) {
    var lo = fromKey < toKey ? fromKey : toKey;
    var hi = fromKey < toKey ? toKey : fromKey;
    c.bulkDayKeys.forEach(function (k) {
      if (k >= lo && k <= hi) c.selected[k] = true;
    });
    c.lastSelectedKey = toKey;
  }

  c.onCellClick = function (cell, $event) {
    if (!cell.inMonth || c.locked) return;
    if (c.bulkMode) {
      // days with no bulk-applicable shift are excluded from bulk selection
      if (!cell.bulkOk) return;
      if ($event.shiftKey && c.lastSelectedKey) {
        selectRange(c.lastSelectedKey, cell.key);
      } else {
        toggleKey(cell.key);
      }
      c.recalc();
      return;
    }
    // single-day → open popover anchored to the clicked cell
    c.openCellKey  = cell.key;
    c.openDate     = cell.date;
    c.draftShift   = c.entries[cell.key] || null;
    c.draftComment = c.comments[cell.key] || '';
    c.saveError    = '';
    c.dropdownOpen = false;
    buildGroupedDropdownList(cell.key);
    c.focusIdx     = cell.idx;
    c.returnIdx    = cell.idx;
    // wait for popover to be inserted, then measure and move focus inside it
    $timeout(function () {
      positionPopover($event.currentTarget);
      focusInPopover();
    });
  };

  /**
   * A refused action: show the server's message where the user is looking and
   * stop. Nothing is closed, cleared or repainted as though the write landed.
   * The entries/comments/allowed lists are re-synced from the response because
   * a refusal returns the current stored state, and the screen may be stale
   * (that is often why the server refused).
   */
  // Text for the polite live region. Saves, refusals and lock changes happen
  // while focus is elsewhere, so sighted-only feedback would be silent to a
  // screen reader. Clearing first makes an identical message announce again.
  c.announcement = '';
  function announce(msg) {
    c.announcement = '';
    $timeout(function () { c.announcement = msg; });
  }

  function fail(field, d) {
    announce('Error: ' + d.error);
    c[field] = d.error;
    c.saving = false;
    c.data.entitlements  = d.entitlements  || c.data.entitlements;
    c.data.allowedShifts = d.allowedShifts || c.data.allowedShifts;
    c.data.entries       = d.entries       || c.data.entries;
    c.data.comments      = d.comments      || c.data.comments;
    c.data.pay           = d.pay;
    patchMapsFromData();
    c.refresh();
  }

  var NETWORK_MSG = 'Could not reach the server. Check your connection and try again.';
  var SESSION_MSG = 'Your session has expired — sign in again.';

  // Login page that returns to this page once the user has signed in.
  c.loginUrl = '/login.do?sysparm_goto_url=' +
    encodeURIComponent(window.location.pathname + window.location.search + window.location.hash);

  function timeoutMs() {
    var s = Number(c.options && c.options.request_timeout_seconds);
    return (s > 0 ? s : 30) * 1000;
  }

  // A login page served in place of JSON arrives as a string / empty body.
  function looksLikeLogin(r) {
    return !r || !r.data || typeof r.data !== 'object';
  }

  // Transport-level failure (network, timeout, session). Nothing is repainted or
  // locked; the error is shown where the action was started, with a Retry.
  function transportFail(field, retry, status) {
    c.saving = false;
    announce('Error: ' + (status === 401 || status === 403 ? SESSION_MSG : NETWORK_MSG));
    if (status === 401 || status === 403) {
      c.sessionExpired = true;
      c[field] = SESSION_MSG;
      c.retries[field] = null;
      return;
    }
    c[field] = NETWORK_MSG;
    c.retries[field] = retry;
  }

  /**
   * Run one server action with a failure path and a timeout guard.
   * `done` makes whichever of response / error / timer lands first the only
   * one that counts, so a late response after the guard fired is ignored.
   */
  function call(field, payload, retry, onOk) {
    var done = false;
    c.saving = true;
    c[field] = '';
    c.retries[field] = null;
    c.sessionExpired = false;
    var timer = $timeout(function () {
      if (done) return;
      done = true;
      transportFail(field, retry, 0);
    }, timeoutMs());
    c.server.get(payload).then(function (r) {
      if (done) return;
      done = true;
      $timeout.cancel(timer);
      if (looksLikeLogin(r)) { transportFail(field, retry, 401); return; }
      if (r.data.error) { fail(field, r.data); return; }
      onOk(r);
    }, function (e) {
      if (done) return;
      done = true;
      $timeout.cancel(timer);
      transportFail(field, retry, e && e.status);
    });
  }

  c.retry = function (field) {
    var fn = c.retries[field];
    if (fn) fn();
  };

  // Where focus goes back to when the popover closes. Set when it opens; the
  // cells are rebuilt on save, so it is an index, never an element reference.
  c.returnIdx = null;

  function popoverEl() { return $element[0].querySelector('.shift-popover'); }

  function popoverFocusables() {
    var pop = popoverEl();
    if (!pop) return [];
    var all = pop.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    return Array.prototype.filter.call(all, function (n) { return !n.disabled && n.offsetParent !== null; });
  }

  function focusInPopover() {
    var list = popoverFocusables();
    // first stop after the close button is the shift dropdown, which is what the user came to change
    var target = $element[0].querySelector('.shift-dropdown__trigger') || list[0];
    if (target) target.focus();
  }

  // Keeps Tab inside the open dialog.
  c.onPopoverKeydown = function ($event) {
    if ($event.key !== 'Tab') return;
    var list = popoverFocusables();
    if (!list.length) return;
    var first = list[0], last = list[list.length - 1];
    if ($event.shiftKey && document.activeElement === first) { $event.preventDefault(); last.focus(); }
    else if (!$event.shiftKey && document.activeElement === last) { $event.preventDefault(); first.focus(); }
  };

  c.closePopover = function () {
    var back = c.returnIdx;
    c.returnIdx = null;
    if (back !== null && back !== undefined) {
      $timeout(function () { focusCellByIdx(back); });
    }
    c.openCellKey  = null;
    c.draftShift   = null;
    c.draftComment = '';
    c.saveError    = '';
    c.dropdownOpen = false;
  };

  function applyDayResponse(r) {
    c.data.entitlements  = r.data.entitlements  || c.data.entitlements;
    c.data.allowedShifts = r.data.allowedShifts || c.data.allowedShifts;
    c.data.entries       = r.data.entries       || c.data.entries;
    c.data.comments      = r.data.comments      || c.data.comments;
    c.data.pay           = r.data.pay;
    patchMapsFromData();
  }

  // ───── Toast with undo ────────────────────────────────────────────────────
  // c.toast = { message, undoFn, timer }. One at a time; showing a new one
  // replaces the old toast and its undo.
  var SHORT_MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  var LONG_MONTHS  = ['January','February','March','April','May','June',
                      'July','August','September','October','November','December'];

  c.toast      = null;
  c.toastError = '';

  function undoMs() {
    var s = Number(c.options && c.options.undo_seconds);
    return (s > 0 ? s : 8) * 1000;
  }

  c.dismissToast = function () {
    if (c.toast && c.toast.timer) $timeout.cancel(c.toast.timer);
    c.toast      = null;
    c.toastError = '';
  };

  function showToast(message, undoFn) {
    c.dismissToast();
    c.toast = { message: message, undoFn: undoFn, timer: $timeout(c.dismissToast, undoMs()) };
  }

  // A refused undo step stays on screen: stop the countdown and the undo.
  $scope.$watch(function () { return c.toastError; }, function (err) {
    if (!err || !c.toast) return;
    if (c.toast.timer) $timeout.cancel(c.toast.timer);
    c.toast.timer  = null;
    c.toast.undoFn = null;
  });

  c.undo = function () {
    if (!c.toast || !c.toast.undoFn || c.saving || c.locked) return;
    if (c.toast.timer) $timeout.cancel(c.toast.timer);
    c.toast.timer = null;
    c.toast.undoFn();
  };

  function copyMap(o) {
    var out = {};
    for (var k in o) out[k] = o[k];
    return out;
  }

  function snapshotDays() {
    return { entries: copyMap(c.entries), comments: copyMap(c.comments) };
  }

  // Dates whose shift or comment differs from the snapshot, with the old values.
  function changedSince(snap) {
    var seen = {}, out = [];
    [snap.entries, c.entries, snap.comments, c.comments].forEach(function (m) {
      for (var k in m) seen[k] = true;
    });
    Object.keys(seen).sort().forEach(function (k) {
      var ps = snap.entries[k] || null, pc = snap.comments[k] || '';
      if (ps !== (c.entries[k] || null) || pc !== (c.comments[k] || '')) {
        out.push({ date: k, shift: ps, comment: pc });
      }
    });
    return out;
  }

  // Replays the inverse one date at a time through the normal save/clear actions,
  // so entitlement rules still apply; stops at the first refusal.
  function undoSteps(items, i) {
    if (i >= items.length) {
      c.dismissToast();
      c.refresh();
      c.saving = false;
      return;
    }
    var it = items[i];
    var payload = it.shift
      ? { action: 'saveDay', date: it.date, shift: it.shift, comment: it.comment }
      : { action: 'clearDay', date: it.date };
    call('toastError', payload, function () { undoSteps(items, i); }, function (r) {
      applyDayResponse(r);
      undoSteps(items, i + 1);
    });
  }

  function undoFor(items) {
    return function () { undoSteps(items, 0); };
  }

  function dayLabel(key) {
    return Number(key.slice(8, 10)) + ' ' + SHORT_MONTHS[Number(key.slice(5, 7)) - 1];
  }

  c.saveCell = function () {
    if (!c.draftShift || !c.openCellKey) return;
    call('saveError', {
      action:  'saveDay',
      date:    c.openCellKey,
      shift:   c.draftShift,
      comment: c.draftComment || ''
    }, c.saveCell, function (r) {
      var savedKey = c.openCellKey, savedShift = c.shiftTypes[c.draftShift];
      applyDayResponse(r);
      c.closePopover();
      c.refresh();
      c.saving = false;
      announce('Saved ' + dayLabel(savedKey) + (savedShift ? ': ' + savedShift.label : ''));
    });
  };

  c.clearCell = function () {
    if (!c.openCellKey) return;
    var key  = c.openCellKey;
    var snap = snapshotDays();
    call('saveError', { action: 'clearDay', date: key }, c.clearCell, function (r) {
      applyDayResponse(r);
      c.closePopover();
      c.refresh();
      c.saving = false;
      var items = changedSince(snap);
      announce('Cleared ' + dayLabel(key));
      if (items.length) showToast('Cleared ' + dayLabel(key), undoFor(items));
    });
  };

  c.selectAllEligible = function () {
    c.bulkDayKeys.forEach(function (k) { c.selected[k] = true; });
    c.recalc();
  };

  // Weekday chips: Mon-Fri. Weekend/holiday on-call days are still reachable
  // through click or range, they just have no chip of their own.
  c.weekdayChips = [
    { dow: 1, label: 'Mon' }, { dow: 2, label: 'Tue' }, { dow: 3, label: 'Wed' },
    { dow: 4, label: 'Thu' }, { dow: 5, label: 'Fri' }
  ];

  // Adds every eligible day that falls on the given weekday ("every Monday").
  c.selectWeekday = function (dow) {
    c.bulkDayKeys.forEach(function (k) {
      if (c.cellByKey[k].date.getDay() === dow) c.selected[k] = true;
    });
    c.recalc();
  };

  c.weekdayAvailable = function (dow) {
    return c.bulkDayKeys.some(function (k) { return c.cellByKey[k].date.getDay() === dow; });
  };

  // Replaces the selection with eligible days that have nothing logged yet.
  c.selectUnlogged = function () {
    c.selected = {};
    c.bulkDayKeys.forEach(function (k) { if (!c.entries[k]) c.selected[k] = true; });
    c.recalc();
  };

  c.invertSelection = function () {
    var next = {};
    c.bulkDayKeys.forEach(function (k) { if (!c.selected[k]) next[k] = true; });
    c.selected = next;
    c.recalc();
  };

  c.clearSelection = function () {
    c.selected = {};
    c.lastSelectedKey = null;
    c.recalc();
  };

  /**
   * Offer last month's pattern as a starting point.
   *
   * The server decides what actually copies: each day must pass isAllowedOn, and
   * grants_co / consumes_co shifts are left out for the same reason bulkSave
   * refuses them. We reseed from the response rather than painting the pattern
   * locally, because days the server skipped must stay blank.
   */
  c.copyPreviousMonth = function () {
    if (c.locked || c.saving) return;
    var snap = snapshotDays();
    var from = LONG_MONTHS[(c.month + 11) % 12];
    call('copyError', { action: 'copyPreviousMonth', year: c.year, month: c.month }, c.copyPreviousMonth, function (r) {
      c.saving = false;
      c.data   = r.data;
      patchMapsFromData();
      c.refresh();
      var items = changedSince(snap);
      if (items.length) {
        showToast('Copied ' + items.length + (items.length === 1 ? ' day' : ' days') + ' from ' + from, undoFor(items));
      }
    });
  };

  c.bulkApply = function (shiftKey) {
    var dates = [];
    for (var k in c.selected) if (c.selected[k]) dates.push(k);
    if (!dates.length) return;
    var snap = snapshotDays();
    call('bulkError', { action: 'bulkSave', dates: dates, shift: shiftKey }, function () { c.bulkApply(shiftKey); }, function (r) {
      applyDayResponse(r);
      c.selected  = {};
      c.bulkMode  = false;
      c.refresh();
      c.saving = false;
      var items = changedSince(snap);
      if (items.length) {
        var t = c.shiftTypes[shiftKey];
        showToast(items.length + (items.length === 1 ? ' day' : ' days') + ' set to ' + (t ? t.label : 'the chosen shift'),
          undoFor(items));
      }
    });
  };

  function optionOn(name) {
    var v = c.options && c.options[name];
    return !(v === false || v === 'false');
  }

  // Footer button: open the summary dialog, or submit straight away when
  // confirm_submit is off.
  c.startSubmit = function () {
    if (!c.canSubmit || c.saving) return;
    if (!optionOn('confirm_submit')) { c.submitMonth(); return; }
    c.confirm = buildConfirmSummary();
    c.confirmOpen = true;
    $timeout(function () {
      var el = $element[0].querySelector('.shift-confirm__dialog');
      if (el) el.focus();
    });
  };

  c.closeConfirm = function () {
    if (!c.confirmOpen) return;
    c.confirmOpen = false;
    $timeout(function () {
      var btn = $element[0].querySelector('.shift-widget__submit');
      if (btn) btn.focus();
    });
  };

  c.confirmSubmit = function () {
    c.closeConfirm();
    c.submitMonth();
  };

  c.onConfirmKeydown = function ($event) {
    if ($event.key === 'Escape' || $event.keyCode === 27) {
      $event.stopPropagation();
      c.closeConfirm();
    }
  };

  function buildConfirmSummary() {
    var prefix = c.year + '-' + ('0' + (c.month + 1)).slice(-2) + '-';
    var counts = c.shiftTypeList
      .map(function (t) { return { type: t, count: c.currentMonthCounts[t.key] || 0 }; })
      .filter(function (x) { return x.count > 0; });
    var days = [], grants = [], consumes = [];
    Object.keys(c.entries).sort().forEach(function (k) {
      if (k.indexOf(prefix) !== 0) return;
      var t = c.shiftTypes[c.entries[k]];
      if (!t) return;
      if (c.comments[k]) days.push({ date: k, text: c.comments[k] });
      if (t.ocRole === 'grants_co')   grants.push({ date: k, label: t.label });
      if (t.ocRole === 'consumes_co') consumes.push({ date: k, label: t.label });
    });
    return {
      counts:   counts,
      comments: days,
      showCo:   optionOn('enable_co_entitlement') && (grants.length || consumes.length) > 0,
      grants:   grants,
      consumes: consumes
    };
  }

  c.submitMonth = function () {
    if (!c.canSubmit) return;
    c.dismissToast();
    // A refusal leaves the calendar exactly as it was: no lock, no repaint.
    call('submitError', { action: 'submitMonth', year: c.year, month: c.month }, c.submitMonth, function (r) {
      // Trust the server's own view of the lock rather than assuming success —
      // a rejected submission (e.g. a weekday went missing between render and
      // click) must not leave the calendar locked on screen.
      c.locked      = !!r.data.locked;
      c.submittedOn = r.data.submittedOn || '';
      applyApprovalState(r.data);
      c.recalc();
      c.saving      = false;
      announce(c.locked ? 'Month submitted and locked' : 'Month was not submitted');
    });
  };

  c.onCellKeydown = function ($event, cell) {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf($event.key) !== -1) {
      $event.preventDefault();
      var idx = cell.idx;
      var newIdx = idx;
      switch ($event.key) {
        case 'ArrowUp':    newIdx = idx - 7; break;
        case 'ArrowDown':  newIdx = idx + 7; break;
        case 'ArrowLeft':  newIdx = idx - 1; break;
        case 'ArrowRight': newIdx = idx + 1; break;
      }
      
      if (newIdx >= 0 && newIdx < c.cells.length) {
          var nextCell = c.cells[newIdx];
          if (nextCell.inMonth) {
              c.focusIdx = newIdx;
              focusCellByIdx(newIdx);
              // Shift+Arrow extends the selection from the anchor, the same as
              // shift-click. The anchor stays put so the range can keep growing.
              if (c.bulkMode && $event.shiftKey && !c.locked) {
                var anchor = c.lastSelectedKey || cell.key;
                if (cell.bulkOk) c.selected[cell.key] = true;
                selectRange(anchor, nextCell.key);
                c.lastSelectedKey = anchor;
                c.recalc();
              }
          }
      }
    }
  };

  c.onKeydown = function ($event) {
    if ($event.key === 'Escape') {
      if (c.dropdownOpen)      { c.dropdownOpen = false; }
      else if (c.pickerOpen)   { c.pickerOpen = false; }
      else if (c.legendOpen)   { c.legendOpen = false; }
      else if (c.bulkMode)     { c.exitBulk(); }
      else if (c.openCellKey)  { c.closePopover(); }
    }
  };

  // ───── Build / refresh derived view state ─────────────────────────────────

  c.refresh = function () {
    buildEntitlements();
    buildPay();
    buildCorrections();
    buildCells();
    buildLastMonth();
    c.monthLabel     = monthLabel(c.year, c.month);
    c.lastMonthLabel = monthLabel(c.data.lastMonthYear, c.data.lastMonthMonth);
    c.recalc();
  };

  c.recalc = function () {
    // 1. logged + total working days for the footer
    c.workingDayCount = c.workingDayKeys.length;
    c.loggedCount = c.workingDayKeys.reduce(function (n, k) {
      return n + (c.entries[k] ? 1 : 0);
    }, 0);
    c.allLogged = c.loggedCount === c.workingDayCount && c.workingDayCount > 0;

    // 2. selection count
    c.selectionCount = 0;
    for (var k in c.selected) if (c.selected[k]) c.selectionCount++;
    // read out by the aria-live region in the bulk bar
    c.selectionAnnounce = c.selectionCount === 0
      ? 'No days selected'
      : c.selectionCount + (c.selectionCount === 1 ? ' day' : ' days') + ' selected of ' + c.bulkDayKeys.length + ' eligible';

    // 3. summary counts — current month (in-month weekdays only)
    c.currentMonthCounts = {};
    c.shiftTypeList.forEach(function (t) { c.currentMonthCounts[t.key] = 0; });
    c.workingDayKeys.forEach(function (key) {
      var cv = c.entries[key];
      if (cv && c.currentMonthCounts[cv] !== undefined) c.currentMonthCounts[cv]++;
    });

    // 4. summary counts for last month
    c.lastMonthCounts = {};
    c.shiftTypeList.forEach(function (t) { c.lastMonthCounts[t.key] = 0; });
    for (var lk in c.data.lastMonthEntries) {
      var v = c.data.lastMonthEntries[lk];
      if (v && c.lastMonthCounts[v] !== undefined) c.lastMonthCounts[v]++;
    }

    // 5. bulk allowed list — intersection of allowed shifts across all selected days
    //    grants_co / consumes_co never appear here while CO entitlement is on —
    //    bulkSave refuses them (blocksBulk), so offering them only invites an error.
    var selectedDates = [];
    for (var sk in c.selected) if (c.selected[sk]) selectedDates.push(sk);
    var coOn = optionOn('enable_co_entitlement');
    var bulkable = c.shiftTypeList.filter(function (t) {
      return !(coOn && t.ocRole !== 'none');
    });
    if (selectedDates.length === 0) {
      c.bulkAllowedList = bulkable;
    } else {
      c.bulkAllowedList = bulkable.filter(function (t) {
        return selectedDates.every(function (d) { return c.isAllowed(t.key, d); });
      });
    }

    // 6. submission window — viewed month locks from its last weekday
    //    through the 2nd weekday of the following month (inclusive).
    var openKey  = lastWorkingDayKey(c.year, c.month);
    var nextY = c.year, nextM = c.month + 1;
    if (nextM > 11) { nextM = 0; nextY++; }
    var closeKey = nthWorkingDayKey(nextY, nextM, 2);
    var today    = c.data.todayKey;
    var inWindow = today >= openKey && today <= closeKey;
    c.canSubmit  = c.allLogged && inWindow && !c.locked;
    c.submitHint = '';
    if (c.allLogged && !c.locked && !inWindow) {
      c.submitHint = today < openKey
        ? 'Submit opens ' + shortDate(openKey)
        : 'Submission window closed ' + shortDate(closeKey);
    }
    // A rejected month is editable again, so the button reads "Resubmit".
    // An approved one says so: "Submitted" on a month the banner has just
    // announced as approved reads like the decision never landed.
    c.submitLabel = c.locked
      ? (c.data.status === 'approved' ? 'Approved' : 'Submitted')
      : (c.wasRejected ? 'Resubmit month' : 'Submit month');

    // 7. re-stamp current shift + comment on cells (entries/comments may have changed)
    c.cells.forEach(function (cell) {
      if (cell.inMonth) {
        cell.shift      = c.entries[cell.key]  || null;
        cell.comment    = c.comments[cell.key] || null;
        cell.hasComment = !!cell.comment;
        cell.corrected  = !!c.correctionByDate[cell.key];
      }
    });
  };

  // ───── Internals ──────────────────────────────────────────────────────────

  /**
   * Copy the month's approval state onto the controller.
   *
   * Called on bootstrap and after every action that can change it, so the
   * banner and the submit-button label never lag behind the server. Only one
   * of wasApproved / wasRejected is ever true; both are false for a month that
   * has not been actioned.
   */
  function applyApprovalState(d) {
    c.status         = d.status || '';
    c.managerComment = d.managerComment || '';
    c.approver       = d.approver || '';
    c.actionedOn     = d.actionedOn || '';
    c.wasApproved    = c.status === 'approved';
    c.wasRejected    = c.status === 'rejected';
  }

  function buildCells() {
    var first = new Date(c.year, c.month, 1);
    var firstDow = (first.getDay() + 6) % 7;             // Mon = 0
    var daysInMonth = new Date(c.year, c.month + 1, 0).getDate();
    var cells = [];
    var idx = 0;
    var i, d;

    // leading days from previous month
    for (i = 0; i < firstDow; i++) {
      d = new Date(c.year, c.month, 1 - (firstDow - i));
      cells.push(makeCell(d, false, idx++));
    }
    // days in month
    for (i = 1; i <= daysInMonth; i++) {
      d = new Date(c.year, c.month, i);
      cells.push(makeCell(d, true, idx++));
    }
    // trailing days from next month so rows are full
    while (cells.length % 7 !== 0) {
      var last = cells[cells.length - 1].date;
      d = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1);
      cells.push(makeCell(d, false, idx++));
    }
    c.cells = cells;
    ensureFocusIdx();
    // Same cell objects in rows of seven, so the template can emit role="row"
    // wrappers. c.cells stays flat: arrow-key movement and data-idx rely on it.
    c.weeks = [];
    for (i = 0; i < cells.length; i += 7) c.weeks.push(cells.slice(i, i + 7));

    // lookup helpers
    c.cellByKey = {};
    c.workingDayKeys = [];
    c.bulkDayKeys = [];
    cells.forEach(function (cell) {
      c.cellByKey[cell.key] = cell;
      if (cell.inMonth && !cell.weekend) c.workingDayKeys.push(cell.key);
      if (cell.bulkOk) c.bulkDayKeys.push(cell.key);
    });
  }

  // A day may join a bulk selection only when the server allows it at least one
  // shift that bulk can apply. grants_co / consumes_co are refused by bulkSave
  // while CO entitlement is on, so they do not count. Mirrors the server rule;
  // the server still enforces it.
  function bulkEligible(key) {
    var allowed = c.allowedShifts[key];
    if (!allowed) return false;
    var coOn = optionOn('enable_co_entitlement');
    return allowed.some(function (id) {
      var t = c.shiftTypes[id];
      return !!t && !(coOn && t.ocRole !== 'none');
    });
  }

  // Evaluated at render time, not stored on the cell: locked and bulk mode change
  // without the cells being rebuilt.
  c.cellLabel = function (cell) { return cellAriaLabel(cell); };

  var WEEKDAY_NAMES = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

  // The spoken name of a cell: full date, what is logged, and anything that
  // changes what the user can do with it. The visible text is only a day number
  // and a short chip, which a screen reader cannot turn into a sentence.
  function cellAriaLabel(cell) {
    var d = cell.date;
    var parts = [WEEKDAY_NAMES[d.getDay()] + ' ' + d.getDate() + ' ' + LONG_MONTHS[d.getMonth()] + ' ' + d.getFullYear()];
    if (!cell.inMonth) { parts.push('not in this month'); return parts.join(', '); }
    var t = cell.shift && c.shiftTypes[cell.shift];
    parts.push(t ? t.label : (cell.weekend ? 'no shift' : 'no shift logged'));
    if (cell.holiday)    parts.push('holiday: ' + cell.holiday);
    if (cell.hasComment) parts.push('has comment');
    if (cell.corrected)  parts.push('corrected by your manager');
    if (c.locked)        parts.push('locked, submitted');
    else if (c.bulkMode && !cell.bulkOk) parts.push('unavailable for bulk edit');
    return parts.join(', ');
  }

  // Roving tabindex: exactly one cell is in the tab order, so Tab enters and
  // leaves the grid in one stop and the arrow keys move within it.
  c.focusIdx = -1;
  function ensureFocusIdx() {
    var cur = c.cells[c.focusIdx];
    if (cur && cur.inMonth) return;
    var pick = null;
    c.cells.forEach(function (cell) {
      if (!pick && cell.inMonth && cell.isToday) pick = cell;
    });
    c.cells.forEach(function (cell) {
      if (!pick && cell.inMonth) pick = cell;
    });
    c.focusIdx = pick ? pick.idx : -1;
  }

  function focusCellByIdx(idx) {
    var el = $element[0].querySelector('.shift-cell[data-idx="' + idx + '"]');
    if (el) el.focus();
  }

  function makeCell(date, inMonth, idx) {
    var key = dateKey(date);
    var dow = date.getDay();
    var weekend = dow === 0 || dow === 6;
    var cell = {
      idx:        idx,
      date:       date,
      key:        key,
      day:        date.getDate(),
      inMonth:    inMonth,
      weekend:    weekend,
      holiday:    inMonth ? (c.holidayNames[key] || null) : null,
      bulkOk:     inMonth && bulkEligible(key),
      isToday:    key === c.data.todayKey,
      future:     inMonth && key > c.data.todayKey,
      shift:      c.entries[key]  || null,
      comment:    c.comments[key] || null,
      hasComment: !!c.comments[key],
      corrected:  inMonth && !!c.correctionByDate[key]
    };
    return cell;
  }

  // Manager corrections for the month, newest first (server order). The newest
  // one per date is the one the popover shows.
  c.corrections = [];
  c.correctionByDate = {};
  c.correctionsOpen = false;

  function shiftLabel(id, emptyText) {
    if (!id) return emptyText;
    var t = c.shiftTypes[id];
    return t ? t.label : 'Shift no longer available';
  }

  function buildCorrections() {
    c.corrections = [];
    c.correctionByDate = {};
    (c.data.corrections || []).forEach(function (row) {
      var item = {
        date:      row.date,
        fromLabel: shiftLabel(row.previousShift, 'No shift'),
        toLabel:   shiftLabel(row.newShift, 'Cleared'),
        reason:    row.reason || '',
        changedBy: row.changedBy || 'Your manager',
        changedOn: row.changedOn || ''
      };
      c.corrections.push(item);
      if (!c.correctionByDate[row.date]) c.correctionByDate[row.date] = item;
    });
  }

  function buildLastMonth() {
    var y = c.data.lastMonthYear, m = c.data.lastMonthMonth;
    var first = new Date(y, m, 1);
    var firstDow = (first.getDay() + 6) % 7;
    var dim = new Date(y, m + 1, 0).getDate();
    var arr = [];
    for (var i = 0; i < firstDow; i++) arr.push({ inMonth: false });
    for (var d = 1; d <= dim; d++) {
      var date = new Date(y, m, d);
      var k = dateKey(date);
      arr.push({ inMonth: true, day: d, shift: c.data.lastMonthEntries[k] || null });
    }
    while (arr.length % 7 !== 0) arr.push({ inMonth: false });
    c.lastMonthCells     = arr;
    c.lastMonthSubmitted = c.data.lastMonthSubmitted || '';
  }

  function dateKey(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function monthLabel(y, m) {
    var months = ['January','February','March','April','May','June',
                  'July','August','September','October','November','December'];
    return months[m] + ' ' + y;
  }

  function lastWorkingDayKey(y, m) {
    var dim = new Date(y, m + 1, 0).getDate();
    for (var d = dim; d >= 1; d--) {
      var dow = new Date(y, m, d).getDay();
      if (dow !== 0 && dow !== 6) return dateKey(new Date(y, m, d));
    }
  }
  function nthWorkingDayKey(y, m, n) {
    var dim = new Date(y, m + 1, 0).getDate(), count = 0;
    for (var d = 1; d <= dim; d++) {
      var dow = new Date(y, m, d).getDay();
      if (dow !== 0 && dow !== 6 && ++count === n) return dateKey(new Date(y, m, d));
    }
  }
  function shortDate(key) {
    var p = key.split('-');
    var d = new Date(+p[0], +p[1] - 1, +p[2]);
    var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    return d.getDate() + ' ' + months[d.getMonth()];
  }

  // Must match the (max-width: 760px) block in the styles: below it the popover
  // is a bottom sheet placed by CSS, above it a popover placed by script.
  var MOBILE_MAX = 760;
  function isMobile() { return window.innerWidth <= MOBILE_MAX; }
  c.isMobile = isMobile();

  function onResize() {
    var now = isMobile();
    if (now === c.isMobile) return;
    $scope.$evalAsync(function () {
      c.isMobile = now;
      // a popover positioned for one layout is wrong in the other; re-anchor or drop it
      if (c.openCellKey) c.closePopover();
    });
  }
  window.addEventListener('resize', onResize);
  $scope.$on('$destroy', function () { window.removeEventListener('resize', onResize); });

  function positionPopover(cellEl) {
    if (!cellEl) return;
    // On mobile the popover is a fixed bottom sheet; CSS handles placement
    if (isMobile()) { c.popoverStyle = {}; return; }
    // cells sit inside row wrappers, so walk up to the wrapper the popover lives in
    var grid = cellEl.closest ? cellEl.closest('.shift-cal__gridwrap') : null;
    if (!grid) return;
    var gr = grid.getBoundingClientRect();
    var cr = cellEl.getBoundingClientRect();
    var POPOVER_W = 280, POPOVER_H_ESTIMATE = 300, GAP = 6;

    var left = cr.left - gr.left;
    var top  = cr.bottom - gr.top + GAP;

    // flip horizontally if would overflow the right edge of the grid
    if (left + POPOVER_W > gr.width) {
      left = cr.right - gr.left - POPOVER_W;
    }
    // flip vertically if would overflow the bottom of the grid
    if (top + POPOVER_H_ESTIMATE > gr.height + 20) {
      top = cr.top - gr.top - POPOVER_H_ESTIMATE - GAP;
      if (top < 0) top = 0;
    }
    c.popoverStyle = { left: left + 'px', top: top + 'px' };
  }

  // ───── Print and download "my month" ───────────────────────────────────────
  // Everything here is built from data already in the client, so a copy of what
  // was submitted costs no extra server round trip.

  c.printMonth = function () { window.print(); };

  // Pay appears in the copy only when the server sent it (show_pay_amounts) AND
  // export_show_pay is not switched off. The second flag can only hide more.
  c.exportShowsPay = function () {
    return optionOn('export_show_pay') && !!c.pay;
  };

  var STATUS_LABELS = { submitted: 'Submitted - awaiting approval', approved: 'Approved', rejected: 'Sent back' };

  function csvStatus() {
    if (c.status) return STATUS_LABELS[c.status] || c.status;
    return c.locked ? 'Submitted - awaiting approval' : 'Not submitted';
  }

  // Quote every field. A value that begins with = + - @ would be run as a formula
  // by a spreadsheet, and the comment column is free text the employee typed, so
  // those get a leading apostrophe.
  function csvField(v) {
    var s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }

  c.buildCsv = function () {
    var withPay = c.exportShowsPay();
    var head = ['Date', 'Day', 'Shift', 'Comment', 'Month status', 'Approver', 'Actioned on'];
    if (withPay) head.push('Rate', 'Currency');
    var rows = [head];
    c.workingDayKeys.concat(c.cells.filter(function (x) { return x.inMonth && x.weekend; }).map(function (x) { return x.key; }))
      .sort()
      .forEach(function (key) {
        var cell = c.cellByKey[key];
        var t = c.entries[key] && c.shiftTypes[c.entries[key]];
        if (!t && !c.comments[key]) return;   // only days that have something to report
        var row = [key, WEEKDAY_NAMES[cell.date.getDay()], t ? t.label : '', c.comments[key] || '',
                   csvStatus(), c.wasApproved ? c.approver : '', c.wasApproved ? c.actionedOn : ''];
        if (withPay) row.push(t && t.rate !== null ? t.rate : '', t ? t.currency : '');
        rows.push(row);
      });
    // CRLF line ends and a BOM so Excel opens the file as UTF-8
    return '\ufeff' + rows.map(function (r) { return r.map(csvField).join(','); }).join('\r\n') + '\r\n';
  };

  c.downloadCsv = function () {
    var name = 'my-shifts-' + c.year + '-' + (c.month < 9 ? '0' : '') + (c.month + 1) + '.csv';
    var blob = new Blob([c.buildCsv()], { type: 'text/csv;charset=utf-8' });
    if (window.navigator.msSaveOrOpenBlob) { window.navigator.msSaveOrOpenBlob(blob, name); return; }
    var url = window.URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    // revoke after the click has been handled
    $timeout(function () { window.URL.revokeObjectURL(url); }, 1000);
  };

  // ───── Mobile: collapsible summary, swipe between months ────────────────────
  // On a phone the summary and last-month grid sit under the calendar and make
  // the page long, so they fold away behind a one-line header.
  c.summaryOpen = false;
  c.toggleSummary = function () { c.summaryOpen = !c.summaryOpen; };

  var SWIPE_MIN_PX = 60;
  var swipe = null;

  function swipeStart(e) {
    // a second finger (pinch) or an open editor is never a month swipe
    if (e.touches.length !== 1 || c.openCellKey || c.saving || c.bulkMode) { swipe = null; return; }
    swipe = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }

  function swipeEnd(e) {
    var s = swipe;
    swipe = null;
    if (!s || !e.changedTouches.length) return;
    var dx = e.changedTouches[0].clientX - s.x;
    var dy = e.changedTouches[0].clientY - s.y;
    // mostly horizontal and long enough, so vertical scrolling never changes month
    if (Math.abs(dx) < SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 2) return;
    $scope.$evalAsync(function () { c.changeMonth(dx < 0 ? 1 : -1); });
  }

  $timeout(function () {
    var wrap = $element[0].querySelector('.shift-cal__gridwrap');
    if (!wrap) return;
    wrap.addEventListener('touchstart', swipeStart, { passive: true });
    wrap.addEventListener('touchend', swipeEnd, { passive: true });
    $scope.$on('$destroy', function () {
      wrap.removeEventListener('touchstart', swipeStart);
      wrap.removeEventListener('touchend', swipeEnd);
    });
  });

  // ───── Mobile: drag the bottom sheet down to dismiss ────────────────────────
  // Delegated on the widget root because the sheet only exists while a day is
  // open (ng-if). Only the handle starts a drag, so scrolling the sheet's own
  // content and selecting text in the comment box are untouched.
  var DRAG_CLOSE_PX = 90;
  var sheetDrag = null;

  function dragStart(e) {
    var handle = e.target.closest ? e.target.closest('.shift-popover__handle') : null;
    var sheet = popoverEl();
    if (!handle || !sheet || e.touches.length !== 1) return;
    sheetDrag = { y: e.touches[0].clientY, dy: 0, sheet: sheet };
    sheet.style.transition = 'none';
  }

  function dragMove(e) {
    if (!sheetDrag) return;
    // only downward; pulling up past the resting position does nothing
    sheetDrag.dy = Math.max(0, e.touches[0].clientY - sheetDrag.y);
    sheetDrag.sheet.style.transform = 'translateY(' + sheetDrag.dy + 'px)';
  }

  function dragEnd() {
    var d = sheetDrag;
    sheetDrag = null;
    if (!d) return;
    d.sheet.style.transition = '';
    d.sheet.style.transform = '';
    if (d.dy > DRAG_CLOSE_PX) $scope.$evalAsync(c.closePopover);
  }

  var rootEl = $element[0];
  rootEl.addEventListener('touchstart', dragStart, { passive: true });
  rootEl.addEventListener('touchmove', dragMove, { passive: true });
  rootEl.addEventListener('touchend', dragEnd, { passive: true });
  rootEl.addEventListener('touchcancel', dragEnd, { passive: true });
  $scope.$on('$destroy', function () {
    rootEl.removeEventListener('touchstart', dragStart);
    rootEl.removeEventListener('touchmove', dragMove);
    rootEl.removeEventListener('touchend', dragEnd);
    rootEl.removeEventListener('touchcancel', dragEnd);
  });

  // ───── Boot ───────────────────────────────────────────────────────────────
  c.refresh();

  // A deep link asks for a month other than the one the server rendered. Bounds
  // still apply, so a link cannot reach past earliest_month / latest_month.
  var linked = monthFromUrl();
  if (linked && c.monthInRange(linked.y, linked.m) && (linked.y !== c.year || linked.m !== c.month)) {
    $timeout(function () { c.goToMonth(linked.y, linked.m); });
  } else {
    syncUrl();
  }

  // Focus the widget root so Esc keybinding works without an extra click
  $timeout(function () { $element[0].focus(); });
};
