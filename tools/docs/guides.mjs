/**
 * The guides that every release must ship (SP-262), in build order. A missing guide fails the build.
 */
export const GUIDES = ['docs/guides/admin-guide.md', 'docs/guides/user-guide.md'];

export function guidesToBuild(existingFiles) {
  const missing = GUIDES.filter(g => existingFiles.indexOf(g) === -1);
  if (missing.length) throw new Error('missing guide: ' + missing.join(', '));
  return GUIDES.slice();
}
