var ShiftPayFeatures = Class.create();

/**
 * ShiftPayFeatures
 * ================
 * Module switches for ShiftPay (SP-224, BRD DD-3). The Comp-Off (CO) module can
 * be turned off per environment without a code change.
 *
 * The switch is the system property x_1995110_shift_0.co_module_enabled, set per
 * environment from deploy/config/<environment>.json. The widget option
 * enable_co_entitlement still applies: CO is on only when both allow it, so a
 * widget can turn CO off but never back on after the environment has turned it off.
 *
 * A missing, blank or unrecognised value counts as on. That is how the module
 * behaved before the switch existed, so an unset property changes nothing.
 */
ShiftPayFeatures.CO_PROPERTY = 'x_1995110_shift_0.co_module_enabled';

ShiftPayFeatures.parseBoolean = function (value, fallback) {
  if (value === undefined || value === null) return fallback;
  var text = String(value).trim().toLowerCase();
  if (text === 'true') return true;
  if (text === 'false') return false;
  return fallback;
};

ShiftPayFeatures.coEnabled = function (widgetOption) {
  var fromProperty = ShiftPayFeatures.parseBoolean(gs.getProperty(ShiftPayFeatures.CO_PROPERTY, 'true'), true);
  var fromOption = ShiftPayFeatures.parseBoolean(widgetOption, true);
  return fromProperty && fromOption;
};
