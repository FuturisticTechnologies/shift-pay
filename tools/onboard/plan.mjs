/**
 * Builds the onboarding plan for a pilot customer (SP-247). The config is checked before any step
 * is planned, so a half-filled config fails here and not partway through an install.
 */
const REQUIRED = ['customer', 'version', 'configFile', 'roles'];

export function buildPlan(config) {
  const missing = REQUIRED.filter(k => !config[k]);
  if (missing.length) throw new Error('config missing: ' + missing.join(', '));
  return [
    { step: 'install', version: config.version },
    { step: 'apply_config', file: config.configFile },
    { step: 'map_roles', count: Object.keys(config.roles).length },
    { step: 'post_install_validation' },
    { step: 'atf_smoke' },
  ];
}
