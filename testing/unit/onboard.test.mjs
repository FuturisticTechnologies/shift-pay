import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../../tools/onboard/plan.mjs';
import { mapRoles } from '../../tools/onboard/roles.mjs';

const config = {
  customer: 'Example Pilot Ltd',
  version: '1.0.0',
  configFile: 'customer-config.json',
  roles: { employee: 'Pilot Staff', manager: 'Pilot Managers' },
};

test('a complete config gives the five steps in order', () => {
  assert.deepEqual(buildPlan(config).map(s => s.step),
    ['install', 'apply_config', 'map_roles', 'post_install_validation', 'atf_smoke']);
});

test('a config with no customer is refused before any step is planned', () => {
  assert.throws(() => buildPlan({ ...config, customer: '' }), /customer/);
});

test('a config with no version is refused before any step is planned', () => {
  assert.throws(() => buildPlan({ ...config, version: undefined }), /version/);
});

test('a role whose group the customer does not have is reported as unmapped', () => {
  assert.deepEqual(mapRoles(config.roles, ['Pilot Staff']), { mapping: { employee: 'Pilot Staff' }, unmapped: ['manager'] });
});
