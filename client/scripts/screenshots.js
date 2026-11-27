// Screenshots of the running app for the presentation (phone size, 2× pixels), using Microsoft Edge.
// Start the app first (npm run demo), then: node client/scripts/screenshots.js [baseUrl] [outDir]
// Pill-scan screens need taught pills; see docs/screenshots/plan3 for those.
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url));
const BASE = process.argv[2] || 'http://localhost:4173';
const OUT = process.argv[3] || join(here, '..', '..', 'docs', 'screenshots', 'plan4');
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge' });
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Fail loudly rather than capture a half-loaded screen. */
async function settled(page) {
  await page.waitForLoadState('networkidle');
  if (await page.getByText('Loading…', { exact: true }).first().isVisible().catch(() => false)) {
    await page.getByText('Loading…', { exact: true }).first().waitFor({ state: 'hidden', timeout: 30_000 });
  }
}

async function session(email) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.setDefaultTimeout(60_000);
  await page.goto(`${BASE}/login`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('demo1234');
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.waitForURL('**/today');
  await page.locator('[data-testid="dose-card"]').first().waitFor();
  await settled(page);
  return { ctx, page };
}

const shot = async (page, name, opts = {}) => {
  const path = join(OUT, `${name}.png`);
  await page.screenshot({ path, ...opts });
  console.log(`  ${path}`);
};

try {
  const riya = await session('riya@demo.app');
  await shot(riya.page, 'riya-today');
  await shot(riya.page, 'riya-today-full', { fullPage: true });
  for (const [path, name] of [['/checkin', 'riya-checkin'], ['/history', 'riya-history'], ['/meds', 'riya-meds']]) {
    await riya.page.goto(`${BASE}${path}`);
    await settled(riya.page);
    await shot(riya.page, name);
  }
  await riya.page.goto(`${BASE}/ai-lab`);
  await riya.page.locator('.lab-section').first().waitFor();
  await settled(riya.page);
  // Section close-ups: hide the fixed tab bar so it doesn't cover the bottom of a section.
  await riya.page.addStyleTag({ content: '.tabbar { display: none !important; }' });
  for (const section of await riya.page.locator('.lab-section').all()) {
    const title = await section.locator('h2').first().textContent();
    await section.scrollIntoViewIfNeeded();
    await section.screenshot({ path: join(OUT, `ai-lab-${slug(title)}.png`) });
    console.log(`  ai-lab-${slug(title)}.png`);
  }
  await riya.ctx.close();

  const arjun = await session('arjun@demo.app');
  await shot(arjun.page, 'arjun-today');
  await arjun.ctx.close();
} finally {
  await browser.close();
}
