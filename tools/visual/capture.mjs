/**
 * Captures the key screens at each viewport (SP-240). Needs Playwright, installed by the
 * visual workflow. Writes one PNG per screen and viewport into visual-out/, for comparison
 * against the approved baselines.
 */
import { readFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export async function captureAll(baseUrl) {
  const { chromium } = await import('playwright');
  const cfg = JSON.parse(readFileSync(join(ROOT, 'deploy', 'visual', 'viewports.json'), 'utf8'));
  const browser = await chromium.launch();
  mkdirSync('visual-out', { recursive: true });
  try {
    for (const [name, size] of Object.entries(cfg.viewports)) {
      const page = await browser.newPage({ viewport: size });
      for (const screen of cfg.screens) {
        await page.goto(`${baseUrl}/${screen}`, { waitUntil: 'networkidle' });
        await page.screenshot({ path: join('visual-out', `${screen}-${name}.png`), fullPage: true });
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
