/**
 * Runs axe on each screen in deploy/a11y/screens.json and writes axe-results.json (SP-241). Needs
 * Playwright and @axe-core/playwright, installed by the a11y workflow.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export async function scanScreens(baseUrl) {
  const { chromium } = await import('playwright');
  const { AxeBuilder } = await import('@axe-core/playwright');
  const screens = JSON.parse(readFileSync(join(ROOT, 'deploy', 'a11y', 'screens.json'), 'utf8')).screens;
  const browser = await chromium.launch();
  const violations = [];
  try {
    const page = await browser.newPage();
    for (const s of screens) {
      await page.goto(baseUrl + s.path, { waitUntil: 'networkidle' });
      const result = await new AxeBuilder({ page }).analyze();
      for (const v of result.violations) violations.push({ screen: s.name, id: v.id, impact: v.impact, nodes: v.nodes.length });
    }
  } finally {
    await browser.close();
  }
  writeFileSync('axe-results.json', JSON.stringify({ violations }, null, 2));
  return violations;
}
