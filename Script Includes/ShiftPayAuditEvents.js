var ShiftPayAuditEvents = Class.create();

/**
 * ShiftPayAuditEvents
 * ===================
 * Shapes ShiftPay audit events before they leave the instance (SP-225). Only
 * whitelisted fields are sent, so a pay amount cannot go to the SIEM by accident:
 * a field has to be added to FIELDS on purpose. The free-text detail field is
 * also checked, because that is where an amount would be typed in.
 */
ShiftPayAuditEvents.TYPES = ['approval', 'rejection', 'export', 'rate_change', 'config_change'];

ShiftPayAuditEvents.FIELDS = ['type', 'actor', 'subject', 'period', 'occurred_on', 'detail'];

ShiftPayAuditEvents.AMOUNT_VALUE = /inr|₹|\$|£|€|\d[\d,]*\.\d{2}/i;

ShiftPayAuditEvents.toSiemEvent = function (raw) {
  if (!raw || ShiftPayAuditEvents.TYPES.indexOf(raw.type) === -1) {
    throw new Error('Unknown audit event type: ' + (raw ? raw.type : raw));
  }
  var out = {};
  ShiftPayAuditEvents.FIELDS.forEach(function (field) {
    if (raw[field] !== undefined && raw[field] !== null && raw[field] !== '') {
      out[field] = String(raw[field]);
    }
  });
  if (out.detail && ShiftPayAuditEvents.AMOUNT_VALUE.test(out.detail)) {
    out.detail = '[redacted: looks like an amount]';
  }
  if (out.occurred_on) {
    var when = new Date(out.occurred_on);
    if (isNaN(when.getTime())) throw new Error('Bad occurred_on: ' + out.occurred_on);
    out.occurred_on = when.toISOString();
  }
  return out;
};
