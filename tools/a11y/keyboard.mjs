/**
 * Keyboard-only checks (SP-241). Every screen must be usable without a mouse. A screen with a
 * dialog must also close it with Esc and hand focus back.
 */
export function keyboardPlan(screens) {
  const checks = [];
  for (const s of screens) {
    checks.push({ screen: s.name, check: 'every control reachable with Tab and activated with Enter or Space' });
    if (s.dialog) checks.push({ screen: s.name, check: 'Esc closes the dialog and returns focus to the control that opened it' });
  }
  return checks;
}
