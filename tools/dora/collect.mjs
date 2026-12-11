/**
 * Reads commit times from `git log --format="%H %cI"` (SP-254) so lead time can be measured from
 * the commit to the deploy.
 */
export function parseGitLog(text) {
  return text.split('\n').filter(Boolean).map(line => {
    const [sha, committedAt] = line.split(' ');
    return { sha, committedAt };
  });
}
