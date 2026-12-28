'use strict';
const { chromium } = require('playwright-core');
const fs = require('fs');
const CHROME = process.env.CHROME_PATH || 'C:/Users/Administrator/AppData/Local/Google/Chrome/Application/chrome.exe';
const STATE = process.env.D2L_STATE || require('path').join(require('os').tmpdir(), 'd2l-state.json');
const SHOTS = process.env.D2L_SHOTS || require('path').resolve(__dirname, '..', 'screenshots');
require('fs').mkdirSync(SHOTS, { recursive: true });
const BASE = 'http://192.168.1.2:5666';
const APP = BASE + '/app/docker2link/';
const results = [];
function rec(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail === undefined ? '' : String(detail) });
  console.log((ok ? '[PASS] ' : '[FAIL] ') + name + (detail ? ' :: ' + detail : ''));
}
(async () => {
  const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--force-device-scale-factor=1'] });
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1, storageState: STATE });
  const page = await ctx.newPage();
  try {
    // 1. 通过编辑弹窗把打开方式改回“新标签打开”
    await page.goto(APP, { waitUntil: 'load' });
    await page.waitForFunction(() => document.getElementById('loading-state').hidden === true && document.querySelectorAll('.card').length === 2, null, { timeout: 15000 });
    const card = page.locator('.card').filter({ hasText: 'Adminer 数据库管理' });
    await card.locator('[data-act="edit"]').click();
    await page.waitForSelector('#modal-edit:not([hidden])');
    await page.locator('#modal-edit label.radio-line').filter({ hasText: '在浏览器新标签打开' }).click();
    await page.click('#btn-edit-submit');
    await page.waitForSelector('#modal-edit', { state: 'hidden', timeout: 15000 });
    await page.waitForFunction(() => {
      const c = Array.from(document.querySelectorAll('.card')).find((x) => x.textContent.indexOf('Adminer 数据库管理') >= 0);
      return !!c && c.textContent.indexOf('新标签打开') >= 0;
    }, null, { timeout: 15000 });
    const edited = (await page.locator('.card').first().innerText()).replace(/\s+/g, ' ');
    rec('编辑弹窗将打开方式改为“新标签打开”并保存', edited.indexOf('新标签打开') >= 0 && edited.indexOf('窗口内打开') < 0, edited.slice(0, 160));

    // 2. 在真实桌面点击图标，应在新标签页打开目标地址
    const desk = await ctx.newPage();
    await desk.goto(BASE + '/', { waitUntil: 'load' });
    await desk.waitForFunction(() => document.body.innerText.indexOf('Adminer 数据库管理') >= 0, null, { timeout: 25000 });
    await desk.waitForTimeout(2000);
    const r = await desk.evaluate(() => {
      const el = Array.from(document.querySelectorAll('[title]')).find((x) => x.getAttribute('title') === 'Adminer 数据库管理');
      const btn = el.closest('[role="button"]');
      const b = btn.getBoundingClientRect();
      return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) };
    });
    const popupPromise = ctx.waitForEvent('page', { timeout: 10000 }).catch(() => null);
    await desk.mouse.click(r.x, r.y);
    const popup = await popupPromise;
    if (popup) {
      await popup.waitForLoadState('domcontentloaded').catch(() => {});
      await popup.waitForTimeout(2500);
      const info = { url: popup.url(), title: await popup.title().catch(() => ''), text: (await popup.locator('body').innerText().catch(() => '')).slice(0, 120) };
      rec('点击桌面图标（新标签打开）打开目标地址 Adminer', info.url.indexOf('http://192.168.1.2:9850/?server=mysql') === 0 && info.title.indexOf('Adminer') >= 0, JSON.stringify(info));
      await popup.screenshot({ path: SHOTS + '/17-desktop-open-newtab.png' });
    } else {
      rec('点击桌面图标（新标签打开）打开目标地址 Adminer', false, 'no popup page');
      await desk.screenshot({ path: SHOTS + '/error-desktop-newtab.png' });
    }
  } catch (err) {
    rec('执行异常', false, err && err.stack ? err.stack : String(err));
  } finally {
    fs.writeFileSync(process.env.D2L_OUT || require('path').resolve(__dirname, '..', 'desktop-url-open.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 2), 'utf8');
    await browser.close();
  }
  process.exitCode = results.some((x) => !x.ok) ? 1 : 0;
})();
