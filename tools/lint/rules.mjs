/**
 * House rules for ShiftPay source (SP-228). Dependency-free on purpose: the
 * pre-commit hook must run on a fresh clone with nothing installed.
 */
export const RULES = {
  'no-gs-log': { pattern: /\bgs\.log\s*\(/, message: 'gs.log is not allowed. Use gs.info or gs.warn.' },
};

export function findViolations(file, text) {
  const out = [];
  text.split(/\r?\n/).forEach((line, i) => {
    for (const [rule, { pattern, message }] of Object.entries(RULES)) {
      if (pattern.test(line)) out.push({ file, line: i + 1, rule, message });
    }
  });
  return out;
}
