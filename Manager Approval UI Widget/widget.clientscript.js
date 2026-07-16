api.controller = function ($scope, $element, $timeout) {
  /**
   * Team Timesheet Approvals — Client Script
   * ========================================
   * Mirrors the calendar widget's contract: the server populates `data`, the
   * controller copies what it needs onto `c` at bootstrap, and every write goes
   * back through c.server.get({action: ...}) which re-runs the whole server
   * script and returns fresh `data`. After a write we re-seed from the response
   * rather than patching optimistically — an approve can legitimately be
   * refused server-side (stale screen, someone else got there first), and the
   * row must then show what the server says, not what we hoped.
   */
  var c = this;

  // ───── Bootstrap ──────────────────────────────────────────────────────────
  // data.rows            [{userId, name, initials, employeeId, status,
  //                        statusLabel, submittedOn, approver, actionedOn,
  //                        managerComment, mix[], totalShifts, weekdaysLogged,
  //                        canAction, totalAmounts?}]
  // data.counts          {submitted, approved, rejected, notSubmitted, all}
  // data.totals          {pendingAmounts, approvedAmounts} | null
  //                      each ...Amounts is [{currency, amount}], one per currency
  // data.showPay         boolean — false means amounts were never sent
  // data.weekdaysInMonth number
  // data.monthLabel      'August 2026'
  // data.canManage       boolean
  // data.actionError     string
  c.filter        = 'all';
  c.search        = '';
  c.saving        = false;
  c.rejecting     = null;   // the row being rejected, or null
  c.rejectComment = '';
  c.rejectError   = '';
  c.detailCells   = [];     // month grid for the open detail panel
  c.historyVisible = [];    // decision log rows, after the search filter
  c.correcting    = null;   // the day being corrected, or null
  c.selected      = {};     // userId → true, for the bulk actions
  c.bulkRejecting = false;  // the bulk reject dialog is open
  c.bulkComment   = '';
  c.bulkError     = '';
  c.weekdayNames  = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  // The first five filter the selected month. History is the odd one out: it
  // spans every month, so it has no count from data.counts and it ignores the
  // month picker entirely.
  c.tabs = c.data.months.map(function(m) {
    return { key: m.year + '-' + m.month, label: m.label, year: m.year, month: m.month };
  });
  c.filter = c.tabs[0].key;
  c.statusFilter = 'all'; // New status filter

  var CURRENCY = { INR: '₹', USD: '$', GBP: '£', EUR: '€' };

  // NOTE: the initial c.recalc() runs at the BOTTOM of this controller, not
  // here. These are function expressions on `c`, not declarations, so they do
  // not hoist — calling recalc before its assignment throws and the widget
  // never renders.


  // ───── Compact (phone) layout ─────────────────────────────────────────────
  // Below the tablet breakpoint the queue is a list of cards instead of a wide
  // table. This matches the 767px media query in the styles, so markup and CSS
  // always switch together. The query is watched, not read once, so rotating a
  // tablet or resizing a window swaps layouts without a reload.
  var COMPACT_QUERY = '(max-width: 767px)';
  var compactMq = window.matchMedia ? window.matchMedia(COMPACT_QUERY) : null;
  c.isCompact = !!(compactMq && compactMq.matches);
  c.menuFor = null;   // userId of the card whose overflow menu is open

  function onCompactChange(e) {
    $scope.$evalAsync(function () {
      c.isCompact = e.matches;
      c.menuFor = null;
    });
  }
  if (compactMq) {
    if (compactMq.addEventListener) compactMq.addEventListener('change', onCompactChange);
    else if (compactMq.addListener) compactMq.addListener(onCompactChange);   // older Safari
  }
  $scope.$on('$destroy', function () {
    if (!compactMq) return;
    if (compactMq.removeEventListener) compactMq.removeEventListener('change', onCompactChange);
    else if (compactMq.removeListener) compactMq.removeListener(onCompactChange);
  });

  // ───── Public API ─────────────────────────────────────────────────────────

  c.setFilter = function (key) {
    c.filter = key;
    // Selection is per view. Carrying it across tabs would let a manager
    // bulk-action rows they can no longer see, which is how accidents happen.
    c.clearSelection();
    
    // Find the month data for the tab
    var monthData = c.tabs.find(function(t) { return t.key === key; });
    if (monthData) {
      loadMonth(monthData.year, monthData.month);
    } else {
      c.recalc();
    }
  };

  // ───── Not submitted tab (reminders) ──────────────────────────────────────
  // Rows come from the same data.rows as the queue; the server marks which are
  // remindable (canRemind) and which were already reminded today. The server
  // decides again on every send, so these checks only shape the screen.
  c.lateRows = [];
  c.lateSel  = {};
  c.lateMonth = c.tabs[0].key;

  c.openLate = function () {
    if (c.saving) return;
    c.filter = 'late';
    c.clearSelection();
    c.closeDetail();
    c.lateSel = {};
    c.recalc();
  };

  // Choosing a month here reloads the queue for it but stays on this tab.
  c.setLateMonth = function () {
    var t = c.tabs.filter(function (x) { return x.key === c.lateMonth; })[0];
    if (t) { c.lateSel = {}; loadMonth(t.year, t.month); }
  };

  c.lateSelectable = function (row) { return !!(row && row.canRemind && !row.remindedToday); };

  c.lateSelectedIds = function () { return Object.keys(c.lateSel); };

  c.lateSelectableCount = function () {
    return (c.lateRows || []).filter(c.lateSelectable).length;
  };

  c.toggleLate = function (row) {
    if (!c.lateSelectable(row)) return;
    if (c.lateSel[row.userId]) delete c.lateSel[row.userId];
    else c.lateSel[row.userId] = true;
  };

  c.lateAllSelected = function () {
    var n = c.lateSelectableCount();
    return n > 0 && c.lateSelectedIds().length === n;
  };

  c.toggleLateAll = function () {
    var select = !c.lateAllSelected();
    c.lateSel = {};
    if (select) (c.lateRows || []).forEach(function (r) { if (c.lateSelectable(r)) c.lateSel[r.userId] = true; });
  };

  c.sendReminder = function (row) {
    if (!c.lateSelectable(row) || c.saving) return;
    send({ action: 'sendReminder', userId: row.userId, year: c.data.year, month: c.data.month });
  };

  c.bulkRemind = function () {
    var ids = c.lateSelectedIds();
    if (!ids.length || c.saving) return;
    send({ action: 'bulkReminder', userIds: ids, year: c.data.year, month: c.data.month },
         function () { c.lateSel = {}; });
  };

  // ───── History tab state ──────────────────────────────────────────────────
  c.hist = { from: '', to: '', decision: '', rows: [], meta: null, loaded: false };

  // The last 24 calendar months, newest first, for the from/to pickers. A select
  // rather than <input type="month">, which desktop Safari does not support.
  c.histMonths = (function () {
    var out = [], y = c.data.year, m = c.data.month;
    for (var i = 0; i < 24; i++) {
      out.push({ value: y + '-' + pad2(m + 1), label: monthName(y, m) });
      m--; if (m < 0) { m = 11; y--; }
    }
    return out;
  })();

  c.openHistory = function () {
    if (c.saving) return;
    c.filter = 'history';
    c.clearSelection();
    c.closeDetail();
    loadHistoryPage(0);
  };

  c.applyHistoryFilters = function () { loadHistoryPage(0); };

  c.loadMoreHistory = function () {
    if (c.hist.meta && c.hist.meta.hasMore) loadHistoryPage(c.hist.rows.length);
  };

  c.historyFiltered = function () { return !!(c.hist.from || c.hist.to || c.hist.decision); };

  c.clearHistoryFilters = function () {
    c.hist.from = c.hist.to = c.hist.decision = '';
    loadHistoryPage(0);
  };

  /** Re-fetch the decision log — it is stale as soon as anything is actioned. */
  c.refreshHistory = function () {
    if (!c.saving) loadHistory();
  };

  // ───── Bulk selection ─────────────────────────────────────────────────────
  // Only actionable (submitted) rows are ever selectable — the server enforces
  // the same rule per row, so a stale screen is refused rather than forced.

  c.clearSelection = function () {
    c.selected      = {};
    c.bulkRejecting = false;
    c.bulkComment   = '';
    c.bulkError     = '';
  };

  c.toggleRow = function (row) {
    if (!row || !row.canAction) return;
    if (c.selected[row.userId]) delete c.selected[row.userId];
    else c.selected[row.userId] = true;
  };

  c.selectedIds = function () {
    var ids = [];
    for (var userId in c.selected) {
      ids.push(userId);
    }
    return ids;
  };

  c.selectedCount = function () { return c.selectedIds().length; };

  c.actionableCount = function () {
    var n = 0, visible = c.visible || [];
    for (var i = 0; i < visible.length; i++) if (visible[i].canAction) n++;
    return n;
  };

  c.allSelected = function () {
    var total = c.actionableCount();
    return total > 0 && c.selectedCount() === total;
  };

  // "Matching" is every row the current filter and search leave in c.visible,
  // across all pages. "Page" is just the rows on screen. Both draw only from
  // c.visible, so neither can reach a row the filters have hidden.
  c.toggleAll = function () {
    var select = !c.allSelected();
    var visible = c.visible || [];
    c.selected = {};
    if (select) {
      for (var i = 0; i < visible.length; i++) {
        if (visible[i].canAction) c.selected[visible[i].userId] = true;
      }
    }
  };

  c.pageActionable = function () {
    var n = 0, rows = c.pageRows || [];
    for (var i = 0; i < rows.length; i++) if (rows[i].canAction) n++;
    return n;
  };

  c.pageAllSelected = function () {
    var rows = c.pageRows || [], total = 0;
    for (var i = 0; i < rows.length; i++) {
      if (!rows[i].canAction) continue;
      total++;
      if (!c.selected[rows[i].userId]) return false;
    }
    return total > 0;
  };

  // Header checkbox: add or drop the rows on this page, leaving other pages' picks alone.
  c.togglePage = function () {
    var select = !c.pageAllSelected();
    var rows = c.pageRows || [];
    for (var i = 0; i < rows.length; i++) {
      if (!rows[i].canAction) continue;
      if (select) c.selected[rows[i].userId] = true;
      else delete c.selected[rows[i].userId];
    }
  };

  // Selected rows that are not on the page being shown, so the bulk bar can say so.
  c.selectedOffPage = function () {
    var onPage = {}, rows = c.pageRows || [], n = 0;
    for (var i = 0; i < rows.length; i++) onPage[rows[i].userId] = true;
    for (var id in c.selected) if (!onPage[id]) n++;
    return n;
  };

  // Filter or search changed: the old page number means nothing now.
  c.onFilterChange = function () {
    c.pageIndex = 0;
    c.recalc();
  };

  c.bulkApprove = function () {
    var ids = c.selectedIds();
    if (!ids.length || c.saving) return;
    send({ action: 'bulkApprove', userIds: ids, year: c.data.year, month: c.data.month },
         function () { c.clearSelection(); });
  };

  c.openBulkReject = function () {
    if (!c.selectedCount()) return;
    c.bulkRejecting = true;
    c.bulkComment   = '';
    c.bulkError     = '';
  };

  c.cancelBulkReject = function () {
    c.bulkRejecting = false;
    c.bulkComment   = '';
    c.bulkError     = '';
  };

  c.confirmBulkReject = function () {
    if (!c.bulkRejecting || c.saving) return;
    var comment = (c.bulkComment || '').replace(/^\s+|\s+$/g, '');
    var problem = reasonProblem(comment);
    if (problem) {
      c.bulkError = problem;
      return;
    }
    var ids = c.selectedIds();
    if (!ids.length) {
      c.bulkError = 'Nothing selected.';
      return;
    }
    // One comment applied to every rejected timesheet — FR-M7.
    send({ action: 'bulkReject', userIds: ids, comment: comment,
           year: c.data.year, month: c.data.month },
         function () { c.clearSelection(); });
  };

  // ───── Sorting ────────────────────────────────────────────────────────────
  // Click a header: ascending, click again: descending, a third click returns to
  // the server's order. Sorting reorders c.visible (every matching row) before it
  // is cut into pages, so page 1 is always the top of the whole result.
  c.sortKey = '';
  c.sortDir = 'asc';

  // Needs-action first when sorting by status, then the others in the order a
  // manager works through them.
  var STATUS_RANK = { submitted: 0, rejected: 1, approved: 2, '': 3 };

  function cmp(a, b) { return a < b ? -1 : (a > b ? 1 : 0); }

  var COMPARE = {
    name:      function (a, b) { return cmp((a.name || '').toLowerCase(), (b.name || '').toLowerCase()); },
    days:      function (a, b) { return cmp(a.weekdaysLogged || 0, b.weekdaysLogged || 0); },
    // Never adds across currencies: rows are ordered by currency code first, then
    // by amount within a currency. totalAmounts is already [{currency, amount}].
    cost:      function (a, b) {
      var x = (a.totalAmounts && a.totalAmounts[0]) || { currency: '', amount: 0 };
      var y = (b.totalAmounts && b.totalAmounts[0]) || { currency: '', amount: 0 };
      return cmp(x.currency, y.currency) || cmp(x.amount, y.amount);
    },
    submitted: function (a, b) { return cmp(a.submittedRaw || '', b.submittedRaw || ''); },
    status:    function (a, b) { return cmp(STATUS_RANK[a.status || ''], STATUS_RANK[b.status || '']); }
  };

  c.sortBy = function (key) {
    if (!COMPARE[key]) return;
    if (c.sortKey !== key)        { c.sortKey = key; c.sortDir = 'asc'; }
    else if (c.sortDir === 'asc') { c.sortDir = 'desc'; }
    else                          { c.sortKey = ''; c.sortDir = 'asc'; }
    c.pageIndex = 0;
    c.recalc();
  };

  // For aria-sort on the <th>: only the active column announces a direction.
  c.ariaSort = function (key) {
    if (c.sortKey !== key) return 'none';
    return c.sortDir === 'asc' ? 'ascending' : 'descending';
  };

  function sortRows(rows) {
    if (!c.sortKey) return rows;
    var f = COMPARE[c.sortKey], sign = c.sortDir === 'asc' ? 1 : -1;
    // decorate with the original index so equal rows keep the server's order
    return rows.map(function (r, i) { return { r: r, i: i }; })
      .sort(function (p, q) { return sign * f(p.r, q.r) || (p.i - q.i); })
      .map(function (p) { return p.r; });
  }

  // ───── Paging ─────────────────────────────────────────────────────────────
  c.pageSize  = (c.data && c.data.defaultPageSize) || 25;
  c.pageIndex = 0;
  c.pageRows  = [];
  c.pageCount = 1;

  c.setPageSize = function (n) {
    c.pageSize  = Number(n) || 25;
    c.pageIndex = 0;
    c.recalc();
  };

  c.goToPage = function (i) {
    c.pageIndex = Math.max(0, Math.min(c.pageCount - 1, i));
    c.recalc();
  };

  /**
   * Rebuild the visible row list.
   *
   * Deliberately a materialised array rather than an ng-repeat filter
   * expression: a filter runs on every digest, and this list is re-derived only
   * when the tab, the search box or the server data actually change.
   */
  c.recalc = function () {
    var needle = (c.search || '').toLowerCase().replace(/^\s+|\s+$/g, '');

    function matches(r) {
      if (!needle) return true;
      return (r.name || '').toLowerCase().indexOf(needle) !== -1 ||
             (r.employeeId || '').toLowerCase().indexOf(needle) !== -1;
    }

    // Status filter
    var rows = (c.data && c.data.rows) || [];
    c.visible = rows.filter(function (r) {
      if (c.statusFilter === 'notSubmitted') { if (r.status) return false; }
      else if (c.statusFilter !== 'all')     { if (r.status !== c.statusFilter) return false; }
      return matches(r);
    });
    c.visible = sortRows(c.visible);

    // The Not submitted tab: everyone a reminder is for in the loaded month. A
    // pick survives only while its row is still remindable — after a send, the
    // row reads "reminded today" and drops out of the selection.
    c.lateRows = rows.filter(function (r) { return r.canRemind; });
    for (var lid in c.lateSel) {
      var lr = rows.filter(function (r) { return r.userId === lid; })[0];
      if (!lr || !c.lateSelectable(lr)) delete c.lateSel[lid];
    }

    // Cut the matching rows into pages. A filter, search or reload can leave the
    // current page past the end, so clamp rather than show an empty table.
    c.pageCount = Math.max(1, Math.ceil(c.visible.length / c.pageSize));
    if (c.pageIndex > c.pageCount - 1) c.pageIndex = c.pageCount - 1;
    c.pageRows = c.visible.slice(c.pageIndex * c.pageSize, (c.pageIndex + 1) * c.pageSize);

    // Sync selection — against every matching row, not just this page, so a
    // selection made on page 1 survives a trip to page 2 but never outlives the
    // filter or search that made the row visible.
    var visibleIds = {};
    for (var i = 0; i < c.visible.length; i++) {
      visibleIds[c.visible[i].userId] = true;
    }
    for (var userId in c.selected) {
      if (!visibleIds[userId]) delete c.selected[userId];
    }

    saveView();   // every state the view cares about changes through here
  };

  c.prevMonth = function () {
    var y = c.data.year, m = c.data.month - 1;
    if (m < 0) { m = 11; y--; }
    loadMonth(y, m);
  };

  c.nextMonth = function () {
    var y = c.data.year, m = c.data.month + 1;
    if (m > 11) { m = 0; y++; }
    loadMonth(y, m);
  };

  /** Drill into one reportee's month. The detail is fetched, never derived. */
  c.openDetail = function (row, done) {
    if (!row || c.saving) { if (done) done(); return; }
    c.saving = true;
    c.server.get({ action: 'loadDetail', userId: row.userId, year: c.data.year, month: c.data.month })
      .then(function (r) {
        c.data   = r.data;
        c.saving = false;
        c.recalc();
        c.detailCells = c.data.detail ? buildDetailCells(c.data.detail) : [];
        if (done) done();
      }, function () { c.saving = false; if (done) done(); });
  };

  c.closeDetail = function () {
    c.data.detail = null;
    c.detailCells = [];
    c.cancelCorrect();
    saveView();   // closing the drill-in does not recalc; drop ?review= from the URL
  };

  // ───── Per-day correction ─────────────────────────────────────────────────

  /**
   * Open the correction dialog for one day.
   *
   * The options offered are `detail.allowedShifts[date]` — what THIS employee
   * could legally have logged on THIS date, computed server-side from their own
   * entitlement windows. The day's current shift is added even when it is no
   * longer in that list (a CO whose entitlement is now consumed is the usual
   * case) so the dialog can show what is there without offering to re-pick it.
   */
  c.openCorrect = function (cell) {
    if (!cell || !cell.inMonth || !c.data.detail || !c.data.detail.canEditDays) return;
    if (c.saving) return;

    var currentId = cell.shift ? cell.shift.shiftId : '';
    var allowed   = (c.data.detail.allowedShifts || {})[cell.key] || [];
    var byId      = catalogueById();

    var opts = [];
    for (var i = 0; i < allowed.length; i++) {
      if (byId[allowed[i]]) opts.push(byId[allowed[i]]);
    }
    if (currentId && byId[currentId]) {
      var present = false;
      for (var j = 0; j < opts.length; j++) {
        if (opts[j].sys_id === currentId) { present = true; break; }
      }
      if (!present) opts.unshift(byId[currentId]);
    }

    c.correcting = {
      key:       cell.key,
      day:       cell.day,
      weekend:   cell.weekend,
      currentId: currentId,
      current:   cell.shift,
      options:   opts,
      choice:    currentId,
      reason:    '',
      error:     ''
    };
  };

  c.cancelCorrect = function () {
    c.correcting = null;
  };

  /** Nothing to send while the pick still matches what is already there. */
  c.correctChanged = function () {
    return !!c.correcting && c.correcting.choice !== c.correcting.currentId;
  };

  c.confirmCorrect = function () {
    if (!c.correcting || c.saving) return;
    var reason = (c.correcting.reason || '').replace(/^\s+|\s+$/g, '');
    if (!reason) {
      // Belt and braces — the button is disabled and the server refuses too.
      c.correcting.error = 'A reason is required to correct a day.';
      return;
    }
    if (!c.correctChanged()) {
      c.correcting.error = 'Pick a different shift, or clear the day.';
      return;
    }
    send({
      action: 'correctDay',
      userId: c.data.detail.userId,
      year:   c.data.year,
      month:  c.data.month,
      date:   c.correcting.key,
      shift:  c.correcting.choice,
      reason: reason
    }, function () {
      // The server returns a re-read detail either way. Keep the panel open —
      // a correction is usually one of several — and rebuild the grid from it.
      c.detailCells = c.data.detail ? buildDetailCells(c.data.detail) : [];
      if (c.data.actionError) {
        if (c.correcting) c.correcting.error = c.data.actionError;
      } else {
        c.cancelCorrect();
      }
    });
  };

  // ───── Card overflow menu (compact layout) ────────────────────────────────
  // One menu open at a time. Every item calls the same c.openDetail / c.approve /
  // c.openReject the table buttons do, so the guards and the server checks are
  // identical on a phone; the menu only changes where the buttons live.
  c.toggleMenu = function (row) {
    if (!row || c.saving) return;
    c.menuFor = c.menuFor === row.userId ? null : row.userId;
  };

  c.closeMenu = function () { c.menuFor = null; };

  c.menuReview = function (row) { c.menuFor = null; c.openDetail(row); };
  c.menuApprove = function (row) { c.menuFor = null; c.approve(row); };
  c.menuReject = function (row) { c.menuFor = null; c.openReject(row); };

  c.approve = function (row) {
    if (!row || !row.canAction || c.saving) return;
    // Approving from inside the detail view returns to the queue: the row is
    // no longer actionable, so leaving the panel open invites a second click.
    send({ action: 'approve', userId: row.userId, year: c.data.year, month: c.data.month },
         function () { c.closeDetail(); });
  };

  c.openReject = function (row) {
    if (!row || !row.canAction) return;
    c.rejecting     = row;
    c.rejectComment = '';
    c.rejectError   = '';
  };

  c.cancelReject = function () {
    c.rejecting     = null;
    c.rejectComment = '';
    c.rejectError   = '';
  };

  // ───── Rejection reasons: quick picks, counter, inline checks ──────────────
  // The counter and the checks use the same number the server enforces
  // (data.commentMax, the manager_comment column length) and count the trimmed
  // text, which is what the server measures, so what the counter says is what
  // the server will accept.
  c.reasonMax = function () { return (c.data && c.data.commentMax) || 1000; };

  c.reasonLength = function (text) {
    return (text || '').replace(/^\s+|\s+$/g, '').length;
  };

  c.reasonNearLimit = function (text) { return c.reasonLength(text) > c.reasonMax() * 0.9; };

  function reasonProblem(text) {
    var n = c.reasonLength(text), max = c.reasonMax();
    if (!n) return 'A reason is required. Spaces alone do not count.';
    if (n > max) return 'Shorten the reason by ' + (n - max) + ' character' + (n - max === 1 ? '' : 's') + '.';
    return '';
  }

  // A quick reason replaces whatever is in the box (it is a starting point, not an
  // append) and leaves the box editable, with focus in it, ready to refine.
  c.useReason = function (which, text) {
    var id;
    if (which === 'bulk') { c.bulkComment = text; c.bulkError = ''; id = 'shift-mgr-bulkreason'; }
    else                  { c.rejectComment = text; c.rejectError = ''; id = 'shift-mgr-reason'; }
    var box = document.getElementById(id);
    if (box) { box.focus(); if (box.setSelectionRange) box.setSelectionRange(text.length, text.length); }
  };

  c.confirmReject = function () {
    if (!c.rejecting || c.saving) return;
    var comment = (c.rejectComment || '').replace(/^\s+|\s+$/g, '');
    var problem = reasonProblem(comment);
    if (problem) {
      // The button stays enabled so this can be shown; the server refuses too.
      c.rejectError = problem;
      return;
    }
    var row = c.rejecting;
    send({ action: 'reject', userId: row.userId, year: c.data.year, month: c.data.month, comment: comment },
         function () { c.cancelReject(); c.closeDetail(); });
  };

  // ───── View helpers ───────────────────────────────────────────────────────

  /** Chip fill straight from the catalogue, with a neutral fallback. */
  c.chipStyle = function (hex) {
    return { background: hex || '#64748B' };
  };

  /**
   * Status is monochrome by design — see the template header. Hue is reserved
   * for shift types, so these differ by fill and weight only.
   */
  c.pillClass = function (status) {
    if (status === 'submitted') return 'shift-mgr__pill--pending';
    if (status === 'approved')  return 'shift-mgr__pill--approved';
    if (status === 'rejected')  return 'shift-mgr__pill--rejected';
    return 'shift-mgr__pill--idle';
  };

  c.pillGlyph = function (status) {
    if (status === 'submitted') return '●';  // filled circle — needs action
    if (status === 'approved')  return '✓';  // check
    if (status === 'rejected')  return '✕';  // cross
    return '○';                              // hollow circle — nothing yet
  };

  /** Tooltip for a corrected day: what it was, what it became, why. */
  c.correctionTip = function (ch) {
    if (!ch) return '';
    return 'Corrected: ' + ch.fromName + ' to ' + ch.toName + ' — "' + ch.reason + '" (' + ch.changedBy + ', ' + ch.changedOn + ')';
  };

  // Review flags are advisory. The glyph is decoration; the title and evidence carry the meaning.
  c.flagGlyph = function (kind) {
    if (kind === 'cost')   return '₹';
    if (kind === 'oncall') return '☾';
    if (kind === 'run')    return '↔';
    return '!';
  };

  /**
   * One amount in its own currency. A code with no symbol here is printed as
   * the code, and a missing one as a bare number — never as some other currency.
   */
  c.money = function (amount, currency) {
    if (amount === null || amount === undefined) return '';
    var n = groupDigits(Math.round(Number(amount) || 0));
    if (!currency) return n;
    return CURRENCY[currency] ? CURRENCY[currency] + n : currency + ' ' + n;
  };

  /** A total: one subtotal per currency, side by side and never added (BR-X6). */
  c.moneyList = function (list) {
    if (!list) return '';
    return list.map(function (t) {
      var text = c.money(t.amount, t.currency);
      return (!t.currency && list.length > 1) ? text + ' (no currency)' : text;
    }).join(' + ');
  };


  // ───── CSV export ─────────────────────────────────────────────────────────
  // Built from c.visible — the rows the current tab, status filter and search
  // leave, across every page — so the file is what the manager is looking at.
  // Money is only ever read from row.totalAmounts, which the server omits when
  // show_pay_amounts is off, so there is nothing to leak and no column to hide.

  /** One CSV cell. Quotes when needed and defuses spreadsheet formulas. */
  function csvCell(v) {
    var s = (v === null || v === undefined) ? '' : String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  /** Header + one line per visible row. Pure: returns text, touches nothing. */
  c.buildCsv = function () {
    var rows = c.visible || [], showPay = !!c.data.showPay;
    var types = [], typeSeen = {}, currencies = [], curSeen = {}, i, j;

    for (i = 0; i < rows.length; i++) {
      var mix = rows[i].mix || [];
      for (j = 0; j < mix.length; j++) {
        if (!typeSeen[mix[j].shiftId]) { typeSeen[mix[j].shiftId] = true; types.push(mix[j]); }
      }
      var amts = showPay ? (rows[i].totalAmounts || []) : [];
      for (j = 0; j < amts.length; j++) {
        var cur = amts[j].currency || '';
        if (!curSeen[cur]) { curSeen[cur] = true; currencies.push(cur); }
      }
    }

    var head = ['Name', 'Employee ID', 'Status', 'Weekdays logged', 'Weekdays in month'];
    types.forEach(function (t) { head.push(t.name); });
    // One column per currency: totals in different currencies are never summed.
    currencies.forEach(function (cur) { head.push('Total pay (' + (cur || 'no currency') + ')'); });
    head.push('Submitted', 'Actioned');

    var lines = [head.map(csvCell).join(',')];
    rows.forEach(function (r) {
      var counts = {};
      (r.mix || []).forEach(function (m) { counts[m.shiftId] = m.count; });
      var line = [r.name, r.employeeId, r.statusLabel || 'Not submitted',
                  r.weekdaysLogged, c.data.weekdaysInMonth];
      types.forEach(function (t) { line.push(counts[t.shiftId] || 0); });
      currencies.forEach(function (cur) {
        var hit = (r.totalAmounts || []).filter(function (a) { return (a.currency || '') === cur; })[0];
        line.push(hit ? Math.round(Number(hit.amount) || 0) : '');
      });
      line.push(r.submittedOn || '', r.actionedOn || '');
      lines.push(line.map(csvCell).join(','));
    });
    return lines.join('\r\n');
  };

  c.exportFileName = function () {
    var s = c.statusFilter && c.statusFilter !== 'all' ? '-' + c.statusFilter : '';
    return 'shiftpay-approvals-' + c.data.year + '-' + pad2(c.data.month + 1) + s + '.csv';
  };

  c.canExport = function () {
    return !!(c.data && c.data.exportEnabled && c.visible && c.visible.length);
  };

  c.downloadCsv = function () {
    if (!c.canExport()) return;
    // BOM so Excel reads the file as UTF-8 (names, ₹ never appears but accents do)
    var blob = new Blob(['﻿' + c.buildCsv()], { type: 'text/csv;charset=utf-8;' });
    var name = c.exportFileName();
    if (window.navigator.msSaveBlob) { window.navigator.msSaveBlob(blob, name); return; }
    var url = window.URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    $timeout(function () { window.URL.revokeObjectURL(url); }, 1000);
  };

  // The print sheet is rendered only while printing: it is a full copy of every
  // matching row, which is not worth keeping in the DOM the rest of the time.
  c.printing = false;
  c.printedOn = '';

  c.printSignoff = function () {
    if (!c.canExport() || c.printing) return;
    var d = new Date();
    c.printedOn = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    c.printing = true;
    // Wait for the digest to render the sheet, then hand over to the browser.
    $timeout(function () {
      window.print();
      c.printing = false;
    }, 50);
  };

  // ───── Internals ──────────────────────────────────────────────────────────

  /** sys_id → catalogue row, rebuilt from whatever data the server last sent. */
  function catalogueById() {
    var map = {}, cat = (c.data && c.data.shiftCatalogue) || [];
    for (var i = 0; i < cat.length; i++) map[cat[i].sys_id] = cat[i];
    return map;
  }

  /**
   * Fetch the decision log.
   *
   * Kept out of `send` because the response carries data.history and we do NOT
   * want the generic post-write reseed to blow it away — every other action
   * returns history: null.
   */
  function loadHistory() { loadHistoryPage(0); }

  /**
   * One page of the log. offset 0 replaces the list (first load, or a filter
   * changed); a later offset appends. The rows are copied onto c.hist because
   * every other action's response carries history: null and would wipe them.
   */
  function loadHistoryPage(offset) {
    if (c.saving) return;
    c.saving = true;
    c.server.get({
      action: 'loadHistory', year: c.data.year, month: c.data.month,
      from: c.hist.from, to: c.hist.to, decision: c.hist.decision, offset: offset
    }).then(function (r) {
      c.data   = r.data;
      c.saving = false;
      var page = r.data.history || [];
      c.hist.rows   = offset ? c.hist.rows.concat(page) : page;
      c.hist.meta   = r.data.historyMeta || { total: c.hist.rows.length, hasMore: false };
      c.hist.loaded = true;
      c.recalc();
    }, function () { c.saving = false; });
  }

  function loadMonth(y, m, done) {
    c.saving = true;
    c.pageIndex = 0;   // a different month is a different list
    c.cancelReject();
    c.cancelCorrect();
    c.clearSelection();
    c.server.get({ action: 'loadQueue', year: y, month: m }).then(function (r) {
      c.data   = r.data;
      c.saving = false;
      c.recalc();
      if (done) done();
    }, function () { c.saving = false; if (done) done(); });
  }

  function send(payload, onDone) {
    c.saving = true;
    c.server.get(payload).then(function (r) {
      c.data   = r.data;
      c.saving = false;
      c.recalc();
      if (onDone) onDone();
    }, function () {
      c.saving = false;
    });
  }

  /**
   * Lay the month out Monday-first, padded to whole weeks.
   *
   * Mirrors the employee calendar's grid so a manager reading this recognises
   * what the employee filled in — same week start, same leading/trailing blanks.
   */
  function buildDetailCells(detail) {
    var y = detail.year, m = detail.month;
    var firstDow = (new Date(y, m, 1).getDay() + 6) % 7;   // Mon = 0
    var dim      = new Date(y, m + 1, 0).getDate();
    var cells = [];

    for (var lead = 0; lead < firstDow; lead++) {
      cells.push({ inMonth: false, key: 'lead-' + lead });
    }
    for (var d = 1; d <= dim; d++) {
      var key = y + '-' + pad2(m + 1) + '-' + pad2(d);
      var dow = new Date(y, m, d).getDay();
      var entry = detail.days[key] || null;
      cells.push({
        inMonth: true,
        key:     key,
        day:     d,
        weekend: dow === 0 || dow === 6,
        shift:   entry,
        comment: entry ? entry.comment : '',
        correction: (detail.corrected || {})[key] || null
      });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ inMonth: false, key: 'trail-' + cells.length });
    }
    return cells;
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  // The array lives inside the function: c.histMonths calls this during
  // bootstrap, before any later `var` in the controller has been assigned.
  function monthName(y, m) {
    return ['January', 'February', 'March', 'April', 'May', 'June', 'July',
            'August', 'September', 'October', 'November', 'December'][m] + ' ' + y;
  }

  /**
   * Indian digit grouping (1,84,500) — the last three digits, then pairs.
   * toLocaleString('en-IN') is not dependable across the browsers Service Portal
   * has to support, so this is done explicitly.
   */
  function groupDigits(n) {
    var neg = n < 0;
    var s = Math.abs(n).toString();
    if (s.length <= 3) return (neg ? '-' : '') + s;
    var last3 = s.slice(-3);
    var rest  = s.slice(0, -3);
    rest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    return (neg ? '-' : '') + rest + ',' + last3;
  }


  // ───── Dialogs: focus trap, Escape, focus return ──────────────────────────
  // The review panel, single reject, bulk reject and correction dialogs are all
  // ng-if'd elements with role="dialog", appended in that order, so the last one
  // in the DOM is the one on top. One helper serves all four, rather than four
  // copies that drift.
  var rootEl = $element[0];
  var FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), ' +
                  'textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function topDialog() {
    var all = rootEl.querySelectorAll('[role="dialog"]');
    return all.length ? all[all.length - 1] : null;
  }

  function focusablesIn(el) {
    return Array.prototype.filter.call(el.querySelectorAll(FOCUSABLE), function (n) {
      return n.offsetParent !== null;
    });
  }

  // Tab wraps inside the dialog instead of walking out into the page behind it.
  function trapTab(e, dlg) {
    var list = focusablesIn(dlg);
    if (!list.length) { e.preventDefault(); dlg.focus(); return; }
    var first = list[0], last = list[list.length - 1], active = document.activeElement;
    if (!dlg.contains(active)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && (active === first || active === dlg)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
  }

  // Closes only the dialog on top. Priority mirrors the DOM order above.
  function closeTopDialog() {
    if (c.correcting)          { c.cancelCorrect(); return true; }
    if (c.bulkRejecting)       { c.cancelBulkReject(); return true; }
    if (c.rejecting)           { c.cancelReject(); return true; }
    if (c.data && c.data.detail) { c.closeDetail(); return true; }
    return false;
  }

  // ───── List shortcuts ─────────────────────────────────────────────────────
  // J / K move between rows, A approves and R rejects the focused row, / jumps
  // to search, ? shows the list. They are plain letters, so they are ignored
  // while typing, with a modifier held, and whenever a dialog is open. A and R
  // act only on a row the manager has deliberately moved to: there is no
  // "current row" to approve by accident from a fresh page.
  c.helpOpen = false;
  c.toggleHelp = function () { c.helpOpen = !c.helpOpen; };

  function isTyping(t) {
    if (!t) return false;
    var tag = (t.tagName || '').toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || !!t.isContentEditable;
  }

  function focusedRowEl() {
    var a = document.activeElement;
    return a && a.closest ? a.closest('tbody tr[data-user]') : null;
  }

  function moveRow(delta) {
    var list = rootEl.querySelectorAll('tbody tr[data-user]');
    if (!list.length) return;
    var cur = focusedRowEl(), idx = -1;
    for (var i = 0; i < list.length; i++) if (list[i] === cur) idx = i;
    var next = idx === -1 ? (delta > 0 ? 0 : list.length - 1)
                          : Math.max(0, Math.min(list.length - 1, idx + delta));
    list[next].focus();
    if (list[next].scrollIntoView) list[next].scrollIntoView({ block: 'nearest' });
  }

  function focusedRow() {
    var el = focusedRowEl();
    if (!el) return null;
    var id = el.getAttribute('data-user'), rows = c.pageRows || [];
    for (var i = 0; i < rows.length; i++) if (rows[i].userId === id) return rows[i];
    return null;
  }

  c.onKeydown = function (e) {
    var dlg = topDialog();
    if (dlg) {
      if (e.key === 'Escape') {
        // Esc closes the dialog, never the page behind it, and never while a write
        // is in flight (the dialog would vanish under a request still deciding).
        e.preventDefault();
        if (!c.saving) closeTopDialog();
      } else if (e.key === 'Tab') {
        trapTab(e, dlg);
      }
      return;
    }
    if (e.key === 'Escape' && c.menuFor) { c.menuFor = null; return; }
    if (e.key === 'Escape' && c.helpOpen) { c.helpOpen = false; return; }
    if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;

    var row;
    switch (e.key) {
      case 'j': e.preventDefault(); moveRow(1);  break;
      case 'k': e.preventDefault(); moveRow(-1); break;
      case 'a':
        row = focusedRow();
        if (row && row.canAction && !c.saving) { e.preventDefault(); c.approve(row); }
        break;
      case 'r':
        row = focusedRow();
        if (row && row.canAction && !c.saving) { e.preventDefault(); c.openReject(row); }
        break;
      case '/':
        var box = rootEl.querySelector('.shift-mgr__search input');
        if (box) { e.preventDefault(); box.focus(); }
        break;
      case '?':
        e.preventDefault();
        c.helpOpen = !c.helpOpen;
        break;
    }
  };

  // Focus goes into a dialog when it opens and back to what opened it when it
  // closes. The invoker is remembered as it was at the moment of the click: a
  // Review button is disabled while its request runs, and the row itself can be
  // re-rendered by the reload, so the row id is kept as a fallback target.
  var lastFocused = null;
  var returnStack = [];

  rootEl.addEventListener('focusin', function (e) { lastFocused = e.target; });

  // A tap anywhere outside the open card menu closes it.
  rootEl.addEventListener('click', function (e) {
    if (!c.menuFor) return;
    var t = e.target;
    if (t && t.closest && t.closest('.shift-mgr__menuwrap')) return;
    $scope.$evalAsync(function () { c.menuFor = null; });
  });
  $scope.$on('$destroy', function () { returnStack = []; lastFocused = null; });

  function rowIdOf(el) {
    var tr = el && el.closest ? el.closest('tr[data-user], .shift-mgr__card[data-user]') : null;
    return tr ? tr.getAttribute('data-user') : '';
  }

  function openDialogCount() {
    return (c.data && c.data.detail ? 1 : 0) + (c.rejecting ? 1 : 0) +
           (c.bulkRejecting ? 1 : 0) + (c.correcting ? 1 : 0);
  }

  function focusIntoDialog() {
    var dlg = topDialog();
    if (!dlg) return;
    // a text box first (reject / correct reasons), otherwise the first control
    var target = dlg.querySelector('textarea, input:not([type="checkbox"])') || focusablesIn(dlg)[0];
    if (!target) { dlg.setAttribute('tabindex', '-1'); target = dlg; }
    target.focus();
  }

  function restoreFocus(entry) {
    if (!entry) return;
    var el = entry.el;
    if (el && document.body.contains(el) && !el.disabled) { el.focus(); return; }
    var row = entry.rowId ? rootEl.querySelector('[data-user="' + entry.rowId + '"]') : null;
    if (row) { row.focus(); return; }
    rootEl.focus();
  }

  $scope.$watch(openDialogCount, function (now, before) {
    if (now === before) return;
    var popped = null, i;
    for (i = before; i < now; i++) returnStack.push({ el: lastFocused, rowId: rowIdOf(lastFocused) });
    for (i = now; i < before; i++) popped = returnStack.pop();
    // wait a tick so the dialog (or the row) is in the DOM before focusing
    $timeout(function () {
      if (now > before) focusIntoDialog();
      else restoreFocus(popped);
    }, 0);
  });

  // ───── Saved and shareable view ───────────────────────────────────────────
  // The month, status filter, search text and open review live in the URL query
  // string, so a link reproduces the screen. The URL wins; localStorage (per
  // manager, behind the remember_view option) fills in whatever the URL does not
  // say. The open review is deliberately URL-only: reopening last week's drill-in
  // on every visit would be a surprise, but a link that points at one is intent.
  //
  // Everything read back is validated, and the review id still goes through the
  // server's assertReportee on loadDetail. A tampered link can ask; it cannot get.
  var STATUS_VALUES = ['all', 'submitted', 'approved', 'rejected', 'notSubmitted'];
  var restoring = true;   // no writes until the restore has finished

  function persistOn() {
    var v = c.options && c.options.remember_view;
    return !(v === false || v === 'false');
  }

  function storeKey() { return 'shiftpay.mgr.view.' + (c.data.userId || 'anon'); }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  // 'YYYY-MM' (1-indexed, as people write it) -> {y, m} with m 0-indexed.
  function parseMonth(v) {
    var p = String(v || '').split('-');
    if (p.length !== 2 || p[0].length !== 4 || p[1].length !== 2) return null;
    var y = Number(p[0]), m = Number(p[1]);
    return (y >= 2000 && y <= 2100 && m >= 1 && m <= 12) ? { y: y, m: m - 1 } : null;
  }

  function isSysId(v) {
    return typeof v === 'string' && v.length === 32 && /^[0-9a-f]+$/.test(v);
  }

  function cleanView(raw) {
    var out = {};
    var month = parseMonth(raw.month);
    if (month) out.month = month;
    if (STATUS_VALUES.indexOf(raw.status) !== -1 && raw.status !== 'all') out.status = raw.status;
    if (typeof raw.q === 'string' && raw.q.replace(/\s+/g, '') !== '') out.q = raw.q.slice(0, 100);
    if (isSysId(raw.review)) out.review = raw.review;
    return out;
  }

  function readUrlView() {
    try {
      var p = new URLSearchParams(window.location.search);
      return { month: p.get('month'), status: p.get('status'), q: p.get('q'), review: p.get('review') };
    } catch (e) { return {}; }
  }

  function readStoredView() {
    if (!persistOn()) return {};
    try { return JSON.parse(window.localStorage.getItem(storeKey()) || '{}') || {}; }
    catch (e) { return {}; }
  }

  function currentView() {
    return {
      month:  c.data.year + '-' + pad2(c.data.month + 1),
      status: c.statusFilter !== 'all' ? c.statusFilter : '',
      q:      (c.search || '').replace(/^\s+|\s+$/g, ''),
      review: (c.data.detail && c.data.detail.userId) || ''
    };
  }

  function saveView() {
    if (restoring || !c.data) return;
    var v = currentView();
    try {
      var p = new URLSearchParams(window.location.search);
      ['month', 'status', 'q', 'review'].forEach(function (k) {
        if (v[k]) p.set(k, v[k]); else p.delete(k);
      });
      var qs = p.toString();
      window.history.replaceState(null, '', window.location.pathname + (qs ? '?' + qs : '') + window.location.hash);
    } catch (e) { /* sandboxed frame: the URL just stays as it was */ }
    if (persistOn()) {
      try { window.localStorage.setItem(storeKey(), JSON.stringify({ month: v.month, status: v.status, q: v.q })); }
      catch (e) { /* storage full or blocked: the view simply is not remembered */ }
    }
  }

  // Differs from what a first-time visitor sees?
  c.viewIsCustom = function () {
    return c.statusFilter !== 'all' || !!(c.search || '').replace(/\s+/g, '') ||
           !!c.sortKey || !!(c.data.detail) ||
           c.data.year !== c.tabs[0].year || c.data.month !== c.tabs[0].month;
  };

  c.resetView = function () {
    c.statusFilter = 'all';
    c.search = '';
    c.sortKey = '';
    c.sortDir = 'asc';
    c.pageIndex = 0;
    c.clearSelection();
    c.closeDetail();
    try { window.localStorage.removeItem(storeKey()); } catch (e) { /* nothing to forget */ }
    var home = c.tabs[0];
    // Leaving History: its filters and loaded pages go with it.
    if (c.filter === 'late') { c.filter = home.key; c.lateMonth = home.key; c.lateSel = {}; }
    if (c.filter === 'history') {
      c.filter = home.key;
      c.hist = { from: '', to: '', decision: '', rows: [], meta: null, loaded: false };
    }
    if (c.data.year !== home.year || c.data.month !== home.month) {
      c.filter = home.key;
      loadMonth(home.year, home.month);
    } else {
      c.recalc();
    }
  };

  function restoreView() {
    var url = cleanView(readUrlView());
    var stored = cleanView(readStoredView());
    // URL first; a stored field fills a gap only if the URL named none of the view
    var hasUrlView = !!(url.month || url.status || url.q || url.review);
    var v = hasUrlView ? url : stored;
    if (v.status) c.statusFilter = v.status;
    if (v.q) c.search = v.q;

    function finish() {
      restoring = false;
      c.recalc();
    }
    function openReview() {
      if (!v.review) { finish(); return; }
      // A refusal comes back as data.actionError with no detail, and the review
      // simply is not shown. Either way the restore is over once it answers.
      c.openDetail({ userId: v.review }, finish);
    }

    if (v.month && (v.month.y !== c.data.year || v.month.m !== c.data.month)) {
      c.filter = v.month.y + '-' + v.month.m;
      loadMonth(v.month.y, v.month.m, openReview);
    } else {
      openReview();
    }
  }

  // ───── Boot ───────────────────────────────────────────────────────────────
  // Last, so every function expression above is assigned before it is called.
  c.recalc();
  restoreView();
};
