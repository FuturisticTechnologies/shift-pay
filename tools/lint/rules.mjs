/**
 * House rules for ShiftPay source (SP-228). Dependency-free on purpose: the
 * pre-commit hook must run on a fresh clone with nothing installed.
 *
 * Rules apply to widget, Script Include and one-time script source only. Docs,
 * tests and tools legitimately mention these things, so they are not checked.
 * Comment lines are skipped: explaining why gs.log is banned must not break the build.
 */
const SOURCE_PATHS = [
  /^(Employee Calendar|Manager Approval|Reporting|Reports|Landing Page|Month Grid) UI Widget\//,
  /^Script Includes\//,
  /^One Time Scripts\//,
];

const COMMENT_LINE = /^\s*(\/\/|\/\*|\*)/;

export const RULES = {
  'no-gs-log': { pattern: /\bgs\.log\s*\(/, message: 'gs.log is not allowed. Use gs.info or gs.warn.' },
  'no-gs-print': {
    pattern: /\bgs\.print\s*\(/,
    message: 'gs.print is blocked inside a scoped app. Use gs.info, which reaches the syslog.',
  },
  'no-hardcoded-sys-id': {
    pattern: /\b[0-9a-f]{32}\b/,
    message: 'hard-coded sys_id. Put it in a system property or look it up instead.',
  },
};

export function isSourcePath(file) {
  const path = file.replace(/\\/g, '/');
  return /\.(js|html)$/.test(path) && SOURCE_PATHS.some(re => re.test(path));
}

export function findViolations(file, text) {
  if (!isSourcePath(file)) return [];
  const out = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (COMMENT_LINE.test(line)) return;
    for (const [rule, { pattern, message }] of Object.entries(RULES)) {
      if (pattern.test(line)) out.push({ file, line: i + 1, rule, message });
    }
  });
  return out;
}
