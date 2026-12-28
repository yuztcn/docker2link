'use strict';
const { chromium } = require('playwright-core');
const CHROME = process.env.CHROME_PATH || 'C:/Users/Administrator/AppData/Local/Google/Chrome/Application/chrome.exe';
const STATE = process.env.D2L_STATE || require('path').join(require('os').tmpdir(), 'd2l-state.json');
const SHOTS = process.env.D2L_SHOTS || require('path').resolve(__dirname, '..', 'screenshots');
const BASE = 'http://192.168.1.2:5666';
(async () => {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'] });
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, storageState: STATE });
  const page = await ctx.newPage();
  await page.goto(BASE + '/', { waitUntil: 'load' });
  await page.waitForFunction(() => document.body.innerText.indexOf('Adminer 数据库管理') >= 0, null, { timeout: 25000 });
  await page.waitForTimeout(2000);
  const r = await page.evaluate(() => {
    const el = Array.from(document.querySelectorAll('[title]')).find((x) => x.getAttribute('title') === 'Adminer 数据库管理');
    const btn = el.closest('[role="button"]');
    const b = btn.getBoundingClientRect();
    return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) };
  });
  await page.mouse.click(r.x, r.y);
  await page.waitForTimeout(7000);
  const frames = [];
  for (const f of page.frames()) {
    let text = '';
    try { text = (await f.locator('body').innerText({ timeout: 2000 })).slice(0, 200); } catch (e) { text = 'ERR ' + e.message; }
    frames.push({ url: f.url(), text });
  }
  console.log(JSON.stringify(frames, null, 2));
  await page.screenshot({ path: SHOTS + '/16-desktop-open-target.png' });
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
