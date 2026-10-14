/**
 * Version for a hotfix (SP-257). A hotfix is a PATCH bump of the release tag it starts from.
 */
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

export function nextPatch(version) {
  const m = SEMVER.exec(version);
  if (!m) throw new Error('not a semver version: ' + version);
  return m[1] + '.' + m[2] + '.' + (Number(m[3]) + 1);
}
