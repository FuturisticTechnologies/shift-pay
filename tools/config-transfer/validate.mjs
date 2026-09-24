/**
 * Bundle validation (SP-237). Refuses a bundle that carries transactional tables, or a
 * property whose name or value looks like a secret. Nothing is imported from a bundle that fails.
 */
const SECRET = /password|secret|token/i;

export function validateBundle(bundle, config) {
  const errors = [];
  if (bundle.schema !== EXPECTED_SCHEMA) errors.push(`bundle schema ${bundle.schema} is not ${EXPECTED_SCHEMA}`);
  for (const name of Object.keys(bundle.tables || {})) {
    if (config.transactional.includes(name)) errors.push(`transactional table ${name} is in the bundle`);
  }
  for (const [name, value] of Object.entries(bundle.properties || {})) {
    if (SECRET.test(name) || SECRET.test(String(value))) errors.push(`property ${name} looks like a secret`);
  }
  return errors;
}

export const EXPECTED_SCHEMA = 1;
