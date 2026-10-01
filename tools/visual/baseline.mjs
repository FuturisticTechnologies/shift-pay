/**
 * Baselines (SP-240). One approved screenshot per screen and viewport. A new baseline is added by a
 * pull request, so it is reviewed like any other change.
 */
export function baselineFile(screen, viewport) {
  return `deploy/visual/baselines/${screen}-${viewport}.png`;
}

// Every screen and viewport that has no approved baseline yet, so a new screen cannot ship unbaselined.
export function missingBaselines(screens, viewports, exists) {
  const missing = [];
  for (const s of screens) {
    for (const v of Object.keys(viewports)) {
      const file = baselineFile(s, v);
      if (!exists(file)) missing.push(file);
    }
  }
  return missing;
}
