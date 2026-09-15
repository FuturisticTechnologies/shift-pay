/**
 * Builds a SHA256SUMS manifest for a release package or evidence bundle (SP-250). One line per file,
 * in the format sha256sum reads: "<hash>  <path>".
 */
export function buildManifest(files) {
  return files.map(f => `${f.sha256}  ${f.path}`).sort().join('\n') + '\n';
}
