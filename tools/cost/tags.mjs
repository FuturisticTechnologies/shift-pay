/**
 * Pipeline cost tags (SP-235). Every pipeline resource carries the project and environment
 * tags, so its cost can be split by project and environment in the monthly summary.
 */
export const REQUIRED_TAGS = ['Project', 'Environment']; // same keys as default_tags in infra/pipeline/versions.tf

export function findUntagged(resources) {
  return resources.filter(r => REQUIRED_TAGS.some(k => !(r.tags && r.tags[k])))
    .map(r => ({ id: r.id, missing: REQUIRED_TAGS.filter(k => !(r.tags && r.tags[k])) }));
}
