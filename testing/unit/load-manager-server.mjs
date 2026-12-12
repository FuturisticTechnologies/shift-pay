import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadScriptInclude } from './load-script-include.mjs';
import { fakeGlide } from './fake-glide.mjs';

/**
 * Run the Manager Approval UI Widget server script, offline.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const WIDGET = path.join(ROOT, 'Manager Approval UI Widget', 'widget.server-script.js');

export const TABLES = {
  lock: 'x_1995110_shift_0_monthly_timesheet',
  sum:  'x_1995110_shift_0_shift_submission_summary',
  cat:  'x_1995110_shift_0_shift_type',
  day:  'x_1995110_shift_0_u_shift_submission',
  ent:  'x_1995110_shift_0_shift_co_entitlement',
  audit: 'x_1995110_shift_0_shift_day_change',
  remind: 'x_1995110_shift_0_shift_reminder',
};

/** Fixed clock: the widget reads "now" through GlideDateTime. */
class GlideDateTimeStub {
  constructor() {}
  getYearLocalTime() { return '2026'; }
  getMonthLocalTime() { return '10'; }
  toString() { return '2026-10-01 00:00:00'; }
}

export function runManagerServer({ input = {}, user = 'manager-1', seed = {}, options = {} } = {}) {
  const tables = {
    [TABLES.lock]: clone(seed.lock || []),
    [TABLES.sum]:  clone(seed.sum  || []),
    [TABLES.cat]:  clone(seed.cat  || []),
    [TABLES.day]:  clone(seed.day  || []),
    [TABLES.ent]:  clone(seed.ent  || []),
    [TABLES.audit]: clone(seed.audit || []),
    [TABLES.remind]: clone(seed.remind || []),
    'sys_user':    clone(seed.sys_user || []),
  };
  const errors = [];
  const info = [];
  const events = [];
  const gs = {
    getUserID: () => user,
    getProperty: (_name, fallback) => fallback,
    info: () => {},
    warn: () => {},
    addErrorMessage: (msg) => errors.push(msg),
    addInfoMessage: (msg) => info.push(msg),
    eventQueue: (...args) => events.push(args),
  };

  const sandbox = loadScriptInclude(
    ['ShiftPayEntitlements', 'ShiftPayCalendarRules', 'ShiftPayAggregator', 'ShiftPayMoney', 'ShiftPayVariance', 'ShiftPayFeatures'],
    { gs, GlideRecord: fakeGlide(tables), GlideDateTime: GlideDateTimeStub }
  );
  sandbox.options = options;
  sandbox.input = input;
  sandbox.data = {};
  vm.runInContext(fs.readFileSync(WIDGET, 'utf8'), sandbox, { filename: WIDGET });

  return { data: sandbox.data, errors, info, tables, events };
}

function clone(rows) {
  return rows.map((r) => ({ ...r }));
}
