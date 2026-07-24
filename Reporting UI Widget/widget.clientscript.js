api.controller = function ($scope, $element, $timeout) {
  /**
   * ShiftPay Reporting — Client Script
   * ==================================
   * Same three-layer contract as the other widgets: the server populates `data`,
   * the controller reads it off `c.data`, the template renders `c`. The only
   * difference is that nothing here writes — every c.server.get() is a re-read
   * with a different scope, month or span.
   *
   * CHART LIFECYCLE. Chart.js owns a <canvas>; AngularJS owns the DOM around it.
   * The two are reconciled by rebuilding, not by patching: a tab switch destroys
   * the chart it is leaving and constructs the one it is entering, on a $timeout
   * so the canvas ng-if has actually rendered first. Charts left alive behind a
   * removed canvas leak their resize listeners and eventually redraw into
   * nothing, which is the bug this avoids.
   *
   * NO DIRECTIVES. A Service Portal widget client script is a controller factory
   * — there is no module to register a directive on — so the canvases are found
   * by class inside $element rather than by id. That is also what makes two
   * instances of this widget on one page safe: ids would collide, $element does
   * not.
   *
   * LOADING CHART.JS. The proper route is an sp_js_include on an sp_dependency
   * attached to this widget; otherwise the widget injects the configured URL
   * itself, so the page works without that plumbing. Either way the resolved
   * constructor is kept on window.__shiftPayChart and never read back off
   * window.Chart — see chartLib() for why the platform's own bundled Chart.js
   * makes that distinction load-bearing. Both paths converge on the same guard:
   * no library, no charts, and a plain-English banner instead of four empty
   * boxes with the numbers still readable underneath.
   *
   * COLOUR. Inherited rule from the calendar and approval widgets — hue means
   * shift type and nothing else. The mix donut uses catalogue color_hex; the
   * trend and team charts are ink and slate; red appears only on expired CO,
   * which is a genuine failure state.
   */
  var c = this;

  // ───── Bootstrap ──────────────────────────────────────────────────────────
  // data.scope        'me' | 'team' | 'org'   — resolved SERVER-side
  // data.scopes       [{key, label, hint}]    — what this user may ask for
  // data.trend        [{key, label, year, month, shifts, onCall, amount, people}]
  // data.mix          [{shiftId, name, description, color_hex, day_category, count, amount}]
  // data.team         [{userId, name, initials, employeeId, shifts, onCall, weekday, amount}]
  // data.co           {earned, consumed, open, expired, soon[]} | null
  // data.approval     {submitted, approved, rejected, latestPending}
  // data.totals       {shifts, onCall, amount, amounts, people}
  //                   amounts is [{currency, amount}]; trend, mix and team rows
  //                   carry the same pair, with amount null when mixed
  // data.currency     the window's one currency, or ''
  // data.mixedCurrency boolean - the window spans more than one currency
  // data.showPay      boolean — false means amounts were never sent
  // data.showTeam     boolean — false in the 'me' scope
  // data.hasData      boolean
  c.tab      = 'trend';
  c.loading  = false;
  c.libError = '';

  c.tabs = [
    { key: 'trend',      label: 'Cost & volume', icon: 'fa-line-chart' },
    { key: 'mix',        label: 'Shift mix',     icon: 'fa-pie-chart'  },
    { key: 'team',       label: 'Team',          icon: 'fa-users'      },
    { key: 'activity',   label: 'Activity',      icon: 'fa-th'         },
    { key: 'timeliness', label: 'Timeliness',    icon: 'fa-clock-o'    },
    { key: 'co',         label: 'CO health',     icon: 'fa-exchange'   }
  ];

  var CURRENCY = { INR: '₹', USD: '$', GBP: '£', EUR: '€' };

  // Ink and its tints. Deliberately hueless — see the colour note above.
  var INK        = '#0F172A';
  var INK_SOFT   = '#94A3B8';
  var INK_FAINT  = '#CBD5E1';
  var GRID       = '#F1F5F9';
  var AXIS_TEXT  = '#64748B';
  var RED        = '#B91C1C';

  var charts = {};   // tab key -> live Chart instance

  // NOTE: the initial draw runs at the BOTTOM of this controller. These are
  // function expressions on `c`, not declarations, so they do not hoist.


  // ───── Public API ─────────────────────────────────────────────────────────

  /**
   * Which tabs this scope offers, recomputed only when `data` changes.
   *
   * Stored on `c` rather than exposed as a function the template calls: ng-repeat
   * over a function that builds a fresh array every digest never stabilises and
   * Angular throws an infinite-digest error.
   */
  function computeTabs() {
    var out = [];
    for (var i = 0; i < c.tabs.length; i++) {
      var k = c.tabs[i].key;
      // 'me' scope: nobody to compare with, and a one-row heatmap is just the
      // trend chart drawn as squares.
      if ((k === 'team' || k === 'activity') && !c.data.showTeam) continue;
      if (k === 'co' && !c.data.coEnabled) continue;    // CO turned off app-wide
      out.push(c.tabs[i]);
    }
    return out;
  }

  c.setTab = function (key) {
    if (c.tab === key) return;
    c.exportOpen = false;
    c.tab = key;
    draw();
  };

  c.setScope = function (key) {
    if (key === c.data.scope) return;
    // A new scope starts from everyone in it, so any single-person focus is dropped.
    reload({ scope: key, person: '' });
  };

  c.setSpan = function (months) {
    if (months === c.data.trendMonths) return;
    reload({ months: months });
  };

  // ───── Drill-through ──────────────────────────────────────────────────────
  // Links are plain URLs to the approvals page; that page checks the reporting
  // line again on arrival, so a hand-edited link gets a refusal, not a record.
  // `month` here is 0-indexed like everywhere in the client; the URL is 1-indexed.

  /** Approvals page for one person's month, or for a whole month when no person. */
  c.reviewUrl = function (userId, year, month) {
    if (!c.data.managerPage) return '';
    var url = '?id=' + encodeURIComponent(c.data.managerPage) +
              '&month=' + year + '-' + (month < 9 ? '0' : '') + (month + 1);
    return userId ? url + '&review=' + encodeURIComponent(userId) : url;
  };

  /** A heatmap cell: show every tab for that person and month. */
  c.focusCell = function (person, monthRow) {
    if (c.loading || !person || !monthRow) return;
    c.tab = 'trend';
    reload({ person: person.userId, year: monthRow.year, month: monthRow.month });
  };

  c.clearFocus = function () { reload({ person: '' }); };

  c.prevMonth = function () { stepMonth(-1); };
  c.nextMonth = function () { stepMonth(1); };

  /** Is the anchor month in the future? Nothing has been logged there yet. */
  c.isFuture = function () {
    var now = new Date();
    return c.data.year > now.getFullYear() ||
           (c.data.year === now.getFullYear() && c.data.month > now.getMonth());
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

  /** Can cost share one axis? Not when hidden, and not across currencies. */
  c.chartsMoney = function () {
    return !!c.data.showPay && !c.data.mixedCurrency;
  };

  /** Share of the window's shifts, as a rounded percentage. */
  c.share = function (count) {
    var total = (c.data.totals && c.data.totals.shifts) || 0;
    if (!total) return 0;
    return Math.round((count / total) * 100);
  };

  /**
   * A person's on-call share, as a rounded percentage.
   *
   * Computed here rather than as an Angular filter inside a ternary in the
   * template — that parses, but only just, and it is the kind of expression that
   * breaks silently on an Angular upgrade.
   */
  c.onCallShare = function (row) {
    if (!row || !row.shifts) return 0;
    return Math.round((row.onCall / row.shifts) * 100);
  };

  /**
   * Decorate the heatmap's numeric cells with the styles that render them.
   *
   * Done once per data load, not from the template. ng-style on a function
   * would rebuild every cell's style object on every digest — with 25 people
   * across 12 months that is 300 objects a tick, for a grid that only changes
   * when the server answers.
   *
   * Intensity is ink at varying alpha, never a hue: the colour rule inherited
   * from the calendar reserves hue for shift type. Scaled against the busiest
   * single person-month in the window, so the darkest cell is always a real
   * observation rather than an arbitrary ceiling.
   */
  function decorateActivity() {
    var act = c.data.activity;
    if (!act) return;
    var max = act.max || 1;

    for (var r = 0; r < act.rows.length; r++) {
      var row = act.rows[r];
      var cells = [];
      for (var i = 0; i < row.cells.length; i++) {
        var v = row.cells[i];
        var alpha = v > 0 ? 0.10 + 0.75 * (v / max) : 0;
        cells.push({
          v: v,
          // An empty month gets a hairline tint, not white: it has to read as
          // "measured and zero" rather than as a gap in the grid.
          style: { background: v > 0 ? 'rgba(15, 23, 42, ' + alpha.toFixed(3) + ')' : GRID },
          strong: alpha > 0.5
        });
      }
      row.heat = cells;
    }
  }

  c.coPercent = function (part) {
    var earned = (c.data.co && c.data.co.earned) || 0;
    if (!earned) return 0;
    return Math.round((part / earned) * 100);
  };

  /**
   * How a "closing soon" entitlement should read. Zero days left is today, not
   * "expired" — the window is inclusive of its end date.
   */
  c.daysLeftLabel = function (n) {
    if (n === null || n === undefined) return 'no deadline set';
    if (n < 0)  return 'overdue';
    if (n === 0) return 'last day';
    return n === 1 ? '1 day left' : n + ' days left';
  };

  c.retryLib = function () {
    c.libError = '';
    draw();
  };


  // ───── Export ─────────────────────────────────────────────────────────────
  // The CSV is the paired table, row for row, built from `c.data` — the same
  // object the template renders — so what is exported is what is shown, for the
  // scope, span and month on screen. Nothing is re-queried: the scope was
  // resolved server-side and `data` already holds only what this user may see.

  /** One CSV cell. Quotes when needed and defuses spreadsheet formulas. */
  function csvCell(v) {
    var s = (v === null || v === undefined) ? '' : String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  /**
   * Append money columns to a table: one per currency, never one mixed column.
   * `lists[i]` is row i's [{currency, amount}]. Does nothing when pay is hidden,
   * so a withheld amount has no column to sit in even if it were present.
   */
  function addMoney(head, rows, lists) {
    if (!c.data.showPay) return;
    var cur = [], seen = {}, i, j;
    for (i = 0; i < lists.length; i++) {
      var l = lists[i] || [];
      for (j = 0; j < l.length; j++) {
        var k = l[j].currency || '';
        if (!seen[k]) { seen[k] = true; cur.push(k); }
      }
    }
    cur.forEach(function (k) { head.push('Cost (' + (k || 'no currency') + ')'); });
    rows.forEach(function (row, idx) {
      cur.forEach(function (k) {
        var hit = (lists[idx] || []).filter(function (a) { return (a.currency || '') === k; })[0];
        row.push(hit ? Math.round(Number(hit.amount) || 0) : '');
      });
    });
  }

  /** The tables behind one report, as [{head, rows}]. Mirrors the template. */
  c.exportTables = function (tab) {
    var d = c.data, head, rows, lists;

    if (tab === 'trend') {
      head = ['Month', 'Shifts', 'On-call']; if (d.showTeam) head.push('People');
      rows = []; lists = [];
      (d.trend || []).forEach(function (t) {
        var r = [t.label, t.shifts, t.onCall]; if (d.showTeam) r.push(t.people);
        rows.push(r); lists.push(t.amounts);
      });
      addMoney(head, rows, lists);
      return [{ head: head, rows: rows }];
    }
    if (tab === 'mix') {
      head = ['Shift type', 'Description', 'Shifts', 'Share %'];
      rows = []; lists = [];
      (d.mix || []).forEach(function (m) {
        rows.push([m.name, m.description || '', m.count, c.share(m.count)]); lists.push(m.amounts);
      });
      addMoney(head, rows, lists);
      return [{ head: head, rows: rows }];
    }
    if (tab === 'team') {
      head = ['Person', 'Employee ID', 'Shifts', 'On-call', 'On-call share %'];
      rows = []; lists = [];
      (d.team || []).forEach(function (p) {
        rows.push([p.name, p.employeeId || '', p.shifts, p.onCall, c.onCallShare(p)]); lists.push(p.amounts);
      });
      addMoney(head, rows, lists);
      return [{ head: head, rows: rows }];
    }
    if (tab === 'activity') {
      var a = d.activity || { months: [], rows: [] };
      head = ['Person'].concat(a.months.map(function (m) { return m.label; }), ['Total', 'On-call']);
      rows = a.rows.map(function (p) {
        return [p.name].concat(p.heat.map(function (h) { return h.v; }), [p.total, p.onCall]);
      });
      return [{ head: head, rows: rows }];
    }
    if (tab === 'timeliness') {
      head = ['Month', 'Days to submit', 'Days to decide', 'Submitted', 'Approved', 'Rejected'];
      // A lag with nothing measured stays blank, never 0: a month nobody
      // submitted did not have a zero-day turnaround.
      rows = ((d.approval && d.approval.months) || []).map(function (m) {
        return [m.label, m.submitLag, m.decisionLag, m.submitted, m.approved, m.rejected];
      });
      return [{ head: head, rows: rows }];
    }
    if (tab === 'co' && d.co) {
      var out = [{ head: ['Measure', 'Count'], rows: [
        ['Earned', d.co.earned], ['Used', d.co.consumed], ['Open', d.co.open], ['Expired unused', d.co.expired]
      ] }];
      if ((d.co.soon || []).length) {
        out.push({ head: ['Person', 'On-call worked', 'Take by', 'Days left'], rows: d.co.soon.map(function (e) {
          return [e.name, e.ocDate, e.windowEnd || '', e.daysLeft];
        }) });
      }
      return out;
    }
    return [];
  };

  c.exportCsv = function (tab) {
    var parts = c.exportTables(tab).map(function (t) {
      return [t.head].concat(t.rows).map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
    });
    return parts.join('\r\n\r\n');
  };

  c.exportName = function (ext) {
    var span = c.tab === 'trend' || c.tab === 'activity' ? '-' + c.data.trendMonths + 'm' : '';
    return 'shiftpay-' + c.tab + '-' + c.data.scope + '-' + c.data.year + '-' +
           (c.data.month < 9 ? '0' : '') + (c.data.month + 1) + span + '.' + ext;
  };

  function saveBlob(blob, name) {
    if (window.navigator.msSaveBlob) { window.navigator.msSaveBlob(blob, name); return; }
    var url = window.URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { window.URL.revokeObjectURL(url); }, 1000);
  }

  c.downloadCsv = function () {
    c.exportOpen = false;
    if (!c.data.exportEnabled) return;
    // BOM so Excel reads names as UTF-8
    saveBlob(new Blob(['﻿' + c.exportCsv(c.tab)], { type: 'text/csv;charset=utf-8;' }), c.exportName('csv'));
  };

  // PNG is offered only where a chart is actually on screen: the tabs with a
  // canvas, and only once Chart.js has drawn into it. With the CDN blocked
  // charts[tab] never exists, so this is false and the menu offers CSV alone.
  c.canPng = function () {
    var ch = charts[c.tab];
    return !!(c.data.exportEnabled && ch && ch.canvas && ch.canvas.toDataURL);
  };

  c.downloadPng = function () {
    c.exportOpen = false;
    if (!c.canPng()) return;
    var src = charts[c.tab].canvas;
    // Chart.js canvases are transparent; paste onto white so the image is
    // readable in a deck with a dark theme.
    var flat = document.createElement('canvas');
    flat.width = src.width;
    flat.height = src.height;
    var g = flat.getContext('2d');
    g.fillStyle = '#FFFFFF';
    g.fillRect(0, 0, flat.width, flat.height);
    g.drawImage(src, 0, 0);
    if (flat.toBlob) {
      flat.toBlob(function (b) { if (b) saveBlob(b, c.exportName('png')); }, 'image/png');
    }
  };

  c.exportOpen = false;
  c.toggleExport = function () { c.exportOpen = !c.exportOpen; };
  c.closeExport = function () { c.exportOpen = false; };


  // ───── Server round trips ─────────────────────────────────────────────────

  function stepMonth(delta) {
    var m = c.data.month + delta;
    var y = c.data.year;
    if (m < 0)  { m = 11; y--; }
    if (m > 11) { m = 0;  y++; }
    reload({ year: y, month: m });
  }

  /**
   * Re-read with a changed parameter. The server re-resolves everything from the
   * payload, so each call sends the full state rather than a delta — a stale
   * field left off would silently reset to the default.
   */
  function reload(changes) {
    if (c.loading) return;
    c.loading = true;

    var payload = {
      scope:  c.data.scope,
      year:   c.data.year,
      month:  c.data.month,
      months: c.data.trendMonths,
      person: c.data.focus ? c.data.focus.userId : ''
    };
    for (var k in changes) payload[k] = changes[k];

    c.server.get(payload).then(function (r) {
      c.data = r.data;
      c.loading = false;
      // The scope may come back as something other than what was asked for —
      // the server decides entitlement, not this script. If the tab we are on
      // no longer exists in the new scope, fall back to the first one that does.
      c.visibleTabs = computeTabs();
      if (!tabExists(c.tab)) c.tab = c.visibleTabs[0].key;
      decorateActivity();
      draw();
    }, function () {
      c.loading = false;
    });
  }

  function tabExists(key) {
    for (var i = 0; i < c.visibleTabs.length; i++) {
      if (c.visibleTabs[i].key === key) return true;
    }
    return false;
  }


  // ───── Chart.js loading ───────────────────────────────────────────────────

  /**
   * The Chart constructor this widget draws with, or null.
   *
   * Deliberately NOT window.Chart. ServiceNow ships its own Chart.js at
   * /scripts/thirdparty/angular-chart/chart.js — a v1/v2 build paired with
   * angular-chart.js — and any widget on the page that pulls the platform's
   * `chart.js` sp_dependency defines window.Chart as that old version. Its
   * options API is incompatible with v4 (v2 wants scales.xAxes as an array),
   * and the failure is silent: charts simply come out wrong. So this widget
   * keeps its own reference and never trusts the global.
   */
  function chartLib() { return window.__shiftPayChart || null; }

  /** Chart.js 3 and 4 share the options API this widget is written against. */
  function isModern(lib) {
    return !!(lib && lib.version && parseInt(lib.version, 10) >= 3);
  }

  /** Ensure a modern Chart constructor is resolved, then call back. */
  function withChartLib(cb) {
    if (chartLib()) { cb(); return; }

    // Someone already put a modern Chart.js on the page — a properly wired
    // sp_js_include, most likely. Adopt it rather than loading a second copy.
    if (isModern(window.Chart)) {
      window.__shiftPayChart = window.Chart;
      cb();
      return;
    }

    var url = c.data.chartLibUrl;
    if (!url) {
      c.libError = 'No charting library is configured for this widget.';
      return;
    }

    // Native Promise, not $q: the deferred has to survive across widget
    // instances on `window`, and no shim is warranted — Chart.js v4 is ES2015+
    // itself, so any browser without Promise cannot run the library anyway.
    if (!window.__shiftPayChartLoad) {
      window.__shiftPayChartLoad = new Promise(function (resolve, reject) {
        // Whatever owned the global before us — the platform's v1/v2, usually.
        var prior = window.Chart;

        var s = document.createElement('script');
        s.src   = url;
        s.async = true;
        s.onload  = function () {
          // A 200 that is not the library — a captive portal, a CDN error page —
          // loads happily and defines nothing. Check for the constructor and its
          // version, not for the load event.
          if (!isModern(window.Chart)) { reject(); return; }
          window.__shiftPayChart = window.Chart;

          // Hand the global back. angular-chart.js binds to window.Chart at
          // module load and would break against v4's API, so leaving v4 sitting
          // on the global would fix our charts by breaking someone else's.
          if (prior) {
            window.Chart = prior;
          } else {
            try { delete window.Chart; } catch (e) { window.Chart = undefined; }
          }
          resolve();
        };
        s.onerror = function () { reject(); };
        document.head.appendChild(s);
      });
    }

    window.__shiftPayChartLoad.then(function () {
      // Resolved outside Angular's digest — $applyAsync is what gets the drawn
      // charts and the cleared banner onto the screen.
      $scope.$applyAsync(function () { c.libError = ''; cb(); });
    }, function () {
      // Let a later retry try again rather than caching the failure forever.
      window.__shiftPayChartLoad = null;
      $scope.$applyAsync(function () {
        c.libError = 'The charting library could not be loaded from ' + url +
                     '. The figures below are still accurate — only the charts are missing.';
      });
    });
  }


  // ───── Drawing ────────────────────────────────────────────────────────────

  /**
   * Draw the active tab's chart.
   *
   * $timeout with no delay lets Angular finish rendering the tab's ng-if before
   * we go looking for its canvas. Without it the canvas for a tab just switched
   * to does not exist yet and the chart silently never appears.
   */
  function draw() {
    destroyAll();
    if (!c.data.hasData) return;
    // The activity heatmap is a CSS grid, not a canvas — no library, and no
    // reason to pay for loading one just because that tab is open.
    if (c.tab === 'activity') return;
    $timeout(function () {
      withChartLib(function () {
        if (c.tab === 'trend')            buildTrend();
        else if (c.tab === 'mix')         buildMix();
        else if (c.tab === 'team')        buildTeam();
        else if (c.tab === 'timeliness')  buildTimeliness();
        else if (c.tab === 'co')          buildCo();
      });
    });
  }

  function canvasFor(key) {
    return $element[0].querySelector('.shift-rep__canvas--' + key);
  }

  function mount(key, config) {
    var el  = canvasFor(key);
    var Lib = chartLib();
    if (!el || !Lib) return;
    destroy(key);
    charts[key] = new Lib(el.getContext('2d'), config);
  }

  function destroy(key) {
    if (charts[key]) { charts[key].destroy(); delete charts[key]; }
  }

  function destroyAll() {
    for (var k in charts) destroy(k);
  }

  // A canvas removed from the DOM with a live Chart on it keeps its window
  // resize listener forever. Service Portal reuses the page, so this matters.
  $scope.$on('$destroy', destroyAll);


  // ───── Chart configurations ───────────────────────────────────────────────

  /**
   * Cost and volume over the window.
   *
   * Cost is bars on the left axis, shift count is a line on the right — the two
   * are different units and sharing one axis would make a rate change look like
   * a volume change. When pay is hidden the bars become the shift count and the
   * second axis disappears entirely, rather than leaving an empty money axis.
   */
  function buildTrend() {
    var labels = [], amounts = [], shifts = [], onCall = [];
    for (var i = 0; i < c.data.trend.length; i++) {
      var t = c.data.trend[i];
      labels.push(t.label);
      amounts.push(t.amount);
      shifts.push(t.shifts);
      onCall.push(t.onCall);
    }

    var datasets = [];
    var scales = {
      x: { grid: { display: false }, ticks: { color: AXIS_TEXT, font: { size: 11 } } }
    };

    if (c.chartsMoney()) {
      datasets.push({
        type: 'bar', label: 'Cost', data: amounts,
        backgroundColor: INK, borderRadius: 3, maxBarThickness: 34,
        yAxisID: 'y', order: 2
      });
      datasets.push({
        type: 'line', label: 'Shifts', data: shifts,
        borderColor: INK_SOFT, backgroundColor: INK_SOFT, borderWidth: 2,
        pointRadius: 3, pointBackgroundColor: '#FFFFFF', tension: 0.3,
        yAxisID: 'y1', order: 1
      });
      scales.y = axis('left',  true);
      scales.y1 = axis('right', false);
      scales.y1.grid = { display: false };
    } else {
      datasets.push({
        type: 'bar', label: 'Shifts', data: shifts,
        backgroundColor: INK, borderRadius: 3, maxBarThickness: 34, order: 2
      });
      datasets.push({
        type: 'line', label: 'On-call', data: onCall,
        borderColor: INK_SOFT, backgroundColor: INK_SOFT, borderWidth: 2,
        pointRadius: 3, pointBackgroundColor: '#FFFFFF', tension: 0.3, order: 1
      });
      scales.y = axis('left', false);
    }

    mount('trend', {
      data: { labels: labels, datasets: datasets },
      options: baseOptions({
        scales: scales,
        plugins: {
          legend: legend(),
          tooltip: tooltip(function (ctx) {
            var isMoney = c.chartsMoney() && ctx.dataset.label === 'Cost';
            return ctx.dataset.label + ': ' +
                   (isMoney ? c.money(ctx.parsed.y, c.data.currency) : ctx.parsed.y);
          })
        }
      })
    });
  }

  /**
   * The shift-type mix over the window, as a doughnut.
   *
   * The only chart that uses hue, and it uses the catalogue's own color_hex — so
   * a slice here is the same colour as that shift's chip on the calendar. A
   * catalogue row with no colour set falls back to a neutral rather than to a
   * palette colour that would imply a meaning it does not have.
   */
  function buildMix() {
    var labels = [], values = [], colors = [];
    for (var i = 0; i < c.data.mix.length; i++) {
      var m = c.data.mix[i];
      labels.push(m.name);
      values.push(m.count);
      colors.push(m.color_hex || INK_FAINT);
    }

    mount('mix', {
      type: 'doughnut',
      data: {
        labels: labels,
        datasets: [{
          data: values,
          backgroundColor: colors,
          borderColor: '#FFFFFF',
          borderWidth: 2,
          hoverOffset: 6
        }]
      },
      options: baseOptions({
        cutout: '62%',
        // A doughnut has no shared index across datasets, so the strip-wide
        // 'index' interaction the bar charts use highlights the wrong arc here.
        interaction: { mode: 'nearest', intersect: true },
        plugins: {
          legend: legend('right'),
          tooltip: tooltip(function (ctx) {
            var row = c.data.mix[ctx.dataIndex] || {};
            var line = ctx.label + ': ' + ctx.parsed + ' shifts (' + c.share(ctx.parsed) + '%)';
            if (c.data.showPay && row.amounts) line += ' · ' + c.moneyList(row.amounts);
            return line;
          })
        }
      })
    });
  }

  /**
   * Per-person comparison: weekday work and on-call work stacked to the total.
   *
   * Stacked rather than grouped because on-call is a *part* of someone's month,
   * not a parallel measure — the bar's full length is their total, and the pale
   * segment is how much of it fell on a weekend or holiday. Horizontal, because
   * these are names and names do not fit under a vertical axis.
   */
  function buildTeam() {
    var labels = [], weekday = [], onCall = [];
    for (var i = 0; i < c.data.team.length; i++) {
      labels.push(c.data.team[i].name);
      weekday.push(c.data.team[i].weekday);
      onCall.push(c.data.team[i].onCall);
    }

    mount('team', {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [
          { label: 'Weekday', data: weekday, backgroundColor: INK,
            borderRadius: 2, maxBarThickness: 22 },
          { label: 'On-call', data: onCall, backgroundColor: INK_SOFT,
            borderRadius: 2, maxBarThickness: 22 }
        ]
      },
      options: baseOptions({
        indexAxis: 'y',
        scales: {
          x: { stacked: true, beginAtZero: true,
               grid: { color: GRID }, border: { display: false },
               ticks: { color: AXIS_TEXT, font: { size: 11 }, precision: 0 } },
          y: { stacked: true, grid: { display: false }, border: { display: false },
               ticks: { color: AXIS_TEXT, font: { size: 11 } } }
        },
        plugins: {
          legend: legend(),
          tooltip: tooltip(function (ctx) {
            var row = c.data.team[ctx.dataIndex] || {};
            var line = ctx.dataset.label + ': ' + ctx.parsed.x;
            if (ctx.datasetIndex === 1 && c.data.showPay && row.amounts) {
              line += ' · month total ' + c.moneyList(row.amounts);
            }
            return line;
          })
        }
      })
    });
  }

  /**
   * How long each stage of the month actually took.
   *
   * A process measure, not a pay measure: bars are days, not money, so this is
   * the one chart where a taller bar is worse. Months with nothing to measure
   * send null and Chart.js leaves a gap — which is the correct reading, because
   * a month nobody submitted did not have a zero-day turnaround.
   */
  function buildTimeliness() {
    var labels = [], submitLag = [], decisionLag = [];
    var months = (c.data.approval && c.data.approval.months) || [];
    for (var i = 0; i < months.length; i++) {
      labels.push(months[i].label);
      submitLag.push(months[i].submitLag);
      decisionLag.push(months[i].decisionLag);
    }

    mount('timeliness', {
      type: 'bar',
      data: {
        labels: labels,
        datasets: [
          { label: 'Days to submit', data: submitLag, backgroundColor: INK,
            borderRadius: 3, maxBarThickness: 26 },
          { label: 'Days to decide', data: decisionLag, backgroundColor: INK_SOFT,
            borderRadius: 3, maxBarThickness: 26 }
        ]
      },
      options: baseOptions({
        scales: {
          x: { grid: { display: false }, border: { display: false },
               ticks: { color: AXIS_TEXT, font: { size: 11 } } },
          // Not beginAtZero-only: submitting before the month closes is
          // legitimate and produces a negative bar, which must stay visible.
          y: { grid: { color: GRID }, border: { display: false },
               ticks: { color: AXIS_TEXT, font: { size: 11 },
                        callback: function (v) { return v + 'd'; } } }
        },
        plugins: {
          legend: legend(),
          tooltip: tooltip(function (ctx) {
            if (ctx.parsed.y === null) return ctx.dataset.label + ': nothing to measure';
            return ctx.dataset.label + ': ' + ctx.parsed.y + ' days';
          })
        }
      })
    });
  }

  /**
   * CO entitlement health.
   *
   * Red is used here and nowhere else in this widget: an expired unused
   * entitlement is a day someone earned and lost, which is exactly the failure
   * state red is reserved for across this app.
   */
  function buildCo() {
    var co = c.data.co || { consumed: 0, open: 0, expired: 0 };

    mount('co', {
      type: 'doughnut',
      data: {
        labels: ['Used', 'Open', 'Expired unused'],
        datasets: [{
          data: [co.consumed, co.open, co.expired],
          backgroundColor: [INK, INK_SOFT, RED],
          borderColor: '#FFFFFF',
          borderWidth: 2,
          hoverOffset: 6
        }]
      },
      options: baseOptions({
        cutout: '62%',
        interaction: { mode: 'nearest', intersect: true },
        plugins: {
          legend: legend('right'),
          tooltip: tooltip(function (ctx) {
            return ctx.label + ': ' + ctx.parsed + ' (' + c.coPercent(ctx.parsed) + '% of earned)';
          })
        }
      })
    });
  }


  // ───── Chart.js option helpers ────────────────────────────────────────────
  // Shared so all four charts read as one system rather than four defaults.

  function baseOptions(extra) {
    var o = {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 220 },
      interaction: { intersect: false, mode: 'index' }
    };
    for (var k in extra) o[k] = extra[k];
    return o;
  }

  function axis(position, money) {
    return {
      position: position,
      beginAtZero: true,
      grid: { color: GRID },
      // Chart.js v4 moved the axis line out of grid.drawBorder into its own
      // `border` block. Setting the old key here would be silently ignored.
      border: { display: false },
      ticks: {
        color: AXIS_TEXT,
        font: { size: 11 },
        precision: money ? undefined : 0,
        callback: function (v) { return money ? c.money(v, c.data.currency) : v; }
      }
    };
  }

  function legend(position) {
    return {
      position: position || 'bottom',
      labels: {
        color: AXIS_TEXT,
        boxWidth: 10,
        boxHeight: 10,
        usePointStyle: true,
        pointStyle: 'circle',
        font: { size: 11 }
      }
    };
  }

  function tooltip(labelFn) {
    return {
      backgroundColor: INK,
      padding: 10,
      cornerRadius: 6,
      displayColors: false,
      titleFont: { size: 12 },
      bodyFont: { size: 12 },
      callbacks: { label: labelFn }
    };
  }


  // ───── Internals ──────────────────────────────────────────────────────────

  /**
   * Indian digit grouping (1,84,500) — the last three digits, then pairs.
   * Same implementation as the approval widget: toLocaleString('en-IN') is not
   * dependable across the browsers Service Portal has to support.
   */
  function groupDigits(n) {
    var neg = n < 0;
    var s = Math.abs(n).toString();
    if (s.length <= 3) return (neg ? '-' : '') + s;
    var last3 = s.slice(-3);
    var rest  = s.slice(0, -3);
    var out = '';
    while (rest.length > 2) {
      out = ',' + rest.slice(-2) + out;
      rest = rest.slice(0, -2);
    }
    return (neg ? '-' : '') + rest + out + ',' + last3;
  }


  /** Days-lag label. Negative means it arrived before the month closed. */
  c.lagLabel = function (n) {
    if (n === null || n === undefined) return '—';
    if (n < 0) return Math.abs(n) + 'd early';
    return n + 'd';
  };


  // A click anywhere outside the Export menu closes it, and so does a tab change.
  $element[0].addEventListener('click', function (e) {
    if (!c.exportOpen) return;
    var t = e.target;
    if (t && t.closest && t.closest('.shift-rep__exportwrap')) return;
    $scope.$evalAsync(function () { c.exportOpen = false; });
  });

  // ───── Initial draw ───────────────────────────────────────────────────────
  c.visibleTabs = computeTabs();
  if (c.visibleTabs.length && !tabExists(c.tab)) c.tab = c.visibleTabs[0].key;
  decorateActivity();
  draw();
};
