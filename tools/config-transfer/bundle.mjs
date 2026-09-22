/**
 * Configuration bundle (SP-237). One file holds the shift catalogue, holiday schedules,
 * properties and export settings. Transactional data is never put in a bundle.
 */
export const SCHEMA_VERSION = 1;

export function buildBundle(tables, properties, config) {
  const transactional = new Set(config.transactional);
  for (const name of Object.keys(tables)) {
    if (transactional.has(name)) throw new Error(`${name} is transactional and cannot be put in a bundle`);
    if (!config.config.includes(name)) throw new Error(`${name} is not a configuration table`);
  }
  const sortedTables = {};
  for (const name of Object.keys(tables).sort()) sortedTables[name] = tables[name];
  const sortedProps = {};
  for (const name of Object.keys(properties).sort()) sortedProps[name] = properties[name];
  return { schema: SCHEMA_VERSION, tables: sortedTables, properties: sortedProps };
}
