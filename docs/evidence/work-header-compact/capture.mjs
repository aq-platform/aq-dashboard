import { chromium } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
const phase = process.argv[2];
if (!['before', 'after'].includes(phase)) throw new Error('Expected before or after');
const dir = fileURLToPath(new URL('.', import.meta.url));
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({ headless: true });
const metrics = [];
for (const width of [1440, 390]) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  await page.goto('http://127.0.0.1:4178/work?scope=project:00000000-0000-0000-0000-000000000001');
  await page.getByRole('region', { name: 'Scrollable dependency tracks' }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${dir}/${phase}-${width}.png` });
  metrics.push(await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth, tracksTop: document.querySelector('[aria-label="Scrollable dependency tracks"]').getBoundingClientRect().top })));
  await page.close();
}
writeFileSync(`${dir}/${phase}-metrics.json`, JSON.stringify(metrics, null, 2) + '\n');
console.log(metrics);
await browser.close();
