import { chromium } from 'playwright';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
const t0 = performance.now();
await page.goto('http://localhost:3740/recruiter', { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForSelector('#pendingBody tr', { timeout: 20000 });
const loadMs = Math.round(performance.now() - t0);
const before = await page.locator('#pendingBody tr[data-idx]').count();
const t1 = performance.now();
await page.fill('#geoFilter', 'Львов');
await page.dispatchEvent('#geoFilter', 'input');
const filterMs = Math.round(performance.now() - t1);
const after = await page.locator('#pendingBody tr[data-idx]').count();
const places = await page.locator('#pendingBody td.place').allTextContents();
const hasOkko = await page.locator('#pendingBody tr', { hasText: 'AI Tech Lead' }).count();
await page.click('#thGeo');
const sorted = await page.locator('#pendingBody td.place').allTextContents();
const mark = await page.locator('#geoSortMark').innerText();
const hint = await page.locator('#pendingCapHint').innerText();
console.log(JSON.stringify({
  loadMs, filterMs, before, after, errors, hasOkko, mark, hint,
  places: places.slice(0, 8),
  sorted: sorted.slice(0, 6),
}, null, 2));
await browser.close();
