/**
 * Version stamp for a guide build (SP-262). The release tag must match the package version, so a
 * guide cannot ship under the wrong version. The tag's leading v is not part of the version.
 */
export function versionStamp(tag, pkgVersion) {
  const version = tag.replace(/^v/, '');
  if (version !== pkgVersion) throw new Error(`tag ${tag} does not match package version ${pkgVersion}`);
  return pkgVersion;
}
