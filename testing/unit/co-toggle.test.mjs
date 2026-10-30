import { stateToValue } from '../../tools/co-toggle/set-co-toggle.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadScriptInclude } from './load-script-include.mjs';

/**
 * ShiftPayFeatures - the Comp-Off module switch (SP-224, BRD DD-3).
 * The environment property and the widget option must both allow CO, and an
 * unset property must behave as it did before the switch existed.
 */

const PROPERTY = 'x_1995110_shift_0.co_module_enabled';

function coEnabled(propertyValue, widgetOption) {
  const { ShiftPayFeatures } = loadScriptInclude(['ShiftPayFeatures'], {
    gs: {
      getProperty: (name, fallback) => (name === PROPERTY && propertyValue !== undefined ? propertyValue : fallback),
      info: () => {},
      warn: () => {},
    },
  });
  return ShiftPayFeatures.coEnabled(widgetOption);
}

test('CO is on when nothing is set, as before the switch existed', () => {
  assert.equal(coEnabled(undefined, undefined), true);
  assert.equal(coEnabled('', ''), true);
});

test('an environment property of false turns CO off, even when the widget option is on', () => {
  assert.equal(coEnabled('false', 'true'), false);
  assert.equal(coEnabled(' FALSE ', undefined), false);
});

test('a widget option of false turns CO off, even when the property is on', () => {
  assert.equal(coEnabled('true', 'false'), false);
});

test('an unrecognised property value counts as on, not off', () => {
  assert.equal(coEnabled('maybe', undefined), true);
});

test('every environment sets the comp-off switch to true or false', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'deploy', 'config');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.json'));
  assert.ok(files.length >= 3, 'expected dev, test and prod config files');
  for (const file of files) {
    const cfg = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    assert.match(String(cfg.properties[PROPERTY]), /^(true|false)$/, `${file} must set ${PROPERTY} to true or false`);
  }
});

test('the ATF matrix maps on and off to the property values', () => {
  assert.equal(stateToValue('on'), 'true');
  assert.equal(stateToValue('off'), 'false');
  assert.throws(() => stateToValue('maybe'), /expected "on" or "off"/);
});
