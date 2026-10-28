var ShiftPayFeatures = Class.create();

/**
 * ShiftPayFeatures
 * ================
 * Module switches for ShiftPay (SP-224, BRD DD-3). Boolean parsing for the
 * switches; the Comp-Off switch itself is added below.
 */
ShiftPayFeatures.parseBoolean = function (value, fallback) {
  if (value === undefined || value === null) return fallback;
  var text = String(value).trim().toLowerCase();
  if (text === 'true') return true;
  if (text === 'false') return false;
  return fallback;
};
