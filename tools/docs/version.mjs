/**
 * Version stamp for a guide build (SP-262). The release tag must match the package version, so a
 * guide cannot ship under the wrong version.
 */
export function versionStamp(tag, pkgVersion) {
  if (tag !== pkgVersion) throw new Error(`tag ${tag} does not match package version ${pkgVersion}`);
  return pkgVersion;
}
