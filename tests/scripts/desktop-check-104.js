'use strict';
// 1.0.4 真实飞牛桌面图标验证：
//   添加 Adminer（容器，自动提取 GIF favicon）与 Jellyfin 影音（自定义地址）→
//   在真实飞牛桌面确认图标出现且引用本应用生成的提取图标 → 清理后重新打开桌面确认消失。
// 用法：node desktop-check-104.js
const { chromium } = require('playwright-core');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CHROME = process.env.CHROME_PATH || 'C:/Users/Administrator/AppData/Local/Google/Chrome/Application/chrome.exe';
const STATE = process.env.D2L_STATE || path.join(os.tmpdir(), 'd2l-state.json');
const BASE = 'http://192.168.1.2:5666';
const APP = BASE + '/app/docker2link/';
const SHOTS = process.env.D2L_SHOTS || path.resolve(__dirname, '..', 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });
const OUT = process.env.D2L_OUT || path.resolve(__dirname, '..', 'desktop-check-104.json');

const results = [];
function rec(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail === undefined ? '' : String(detail) });
  console.log((ok ? '[PASS] ' : '[FAIL] ') + name + (detail ? ' :: ' + detail : ''));
}

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--force-device-scale-factor=1'],
  });
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1, storageState: STATE });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  try {
    // ---- 1. 添加两条快捷方式（Adminer 容器 + 自定义 Jellyfin）----
    await page.goto(APP, { waitUntil: 'load' });
    await page.waitForFunction(() => document.getElementById('loading-state') && document.getElementById('loading-state').hidden === true, null, { timeout: 15000 });
    await page.evaluate(async () => {
      const d = await (await fetch('api/desktop', { headers: { Accept: 'application/json' } })).json();
      for (const svc of ['docker2link.docker.1Panel-adminer-w1cn-p9850', 'docker2link.custom.192-168-10-2-8096']) {
        if (((d.items || []).some((x) => x.service === svc))) {
          await fetch('api/desktop?service=' + encodeURIComponent(svc) + '&app=docker2link', { method: 'DELETE', headers: { Accept: 'application/json' } });
        }
      }
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => document.getElementById('loading-state') && document.getElementById('loading-state').hidden === true, null, { timeout: 15000 });

    await page.click('#btn-add');
    await page.waitForSelector('#modal-add:not([hidden])');
    await page.waitForFunction(() => {
      const box = document.getElementById('container-list');
      return box && box.querySelector('.crow') && !/正在读取/.test(box.textContent);
    }, null, { timeout: 15000 });
    await page.click('#container-list .crow[data-cname="1Panel-adminer-w1cn"]');
    await page.waitForFunction(() => {
      const img = document.getElementById('add-icon-img');
      return document.getElementById('add-title').value === '1Panel-adminer-w1cn' && img && !img.hidden && img.complete && img.naturalWidth > 8 && (img.getAttribute('src') || '').indexOf('container-icon') >= 0 && (document.getElementById('add-icon-state').textContent || '').indexOf('已自动提取') >= 0;
    }, null, { timeout: 15000 });
    await page.click('#btn-add-submit');
    await page.waitForSelector('#modal-add', { state: 'hidden', timeout: 15000 });
    await page.waitForFunction(() => Array.from(document.querySelectorAll('#card-grid .card')).some((c) => (c.querySelector('.card-title') || {}).textContent === '1Panel-adminer-w1cn'), null, { timeout: 15000 });

    await page.click('#btn-add');
    await page.waitForSelector('#modal-add:not([hidden])');
    await page.click('.tab[data-tab="custom"]');
    await page.fill('#add-title', 'Jellyfin 影音');
    await page.fill('#add-url', 'http://192.168.10.2:8096/');
    await page.click('#btn-add-submit');
    await page.waitForSelector('#modal-add', { state: 'hidden', timeout: 15000 });
    await page.waitForFunction(() => Array.from(document.querySelectorAll('#card-grid .card')).some((c) => (c.querySelector('.card-title') || {}).textContent === 'Jellyfin 影音'), null, { timeout: 15000 });
    await page.waitForTimeout(1200);
    rec('已在应用内添加 Adminer 容器快捷方式与 Jellyfin 自定义快捷方式', true, '');

    // ---- 2. 打开真实飞牛桌面检查图标 ----
    await page.goto(BASE + '/', { waitUntil: 'load' });
    await page.waitForFunction(() => document.body.innerText.indexOf('docker快捷方式') >= 0, null, { timeout: 25000 });
    await page.waitForFunction(() => document.body.innerText.indexOf('1Panel-adminer-w1cn') >= 0 && document.body.innerText.indexOf('Jellyfin 影音') >= 0, null, { timeout: 25000 });
    await page.waitForTimeout(2000);
    const info = await page.evaluate(() => {
      function find(title) {
        const labels = Array.from(document.querySelectorAll('[title]')).filter((x) => x.getAttribute('title') === title);
        const first = labels[0] || null;
        const btn = first ? (first.closest('[role="button"]') || first.closest('button') || first.parentElement) : null;
        const html = btn ? btn.outerHTML : '';
        const r = btn ? btn.getBoundingClientRect() : null;
        return {
          found: !!first,
          labelCount: labels.length,
          html: html.slice(0, 1200),
          iconRefs: (html.match(/dk-[A-Za-z0-9._-]+/g) || []).slice(0, 4),
          rect: r ? { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), w: Math.round(r.width), h: Math.round(r.height) } : null,
        };
      }
      return { app: find('docker快捷方式'), adminer: find('1Panel-adminer-w1cn'), jellyfin: find('Jellyfin 影音') };
    });
    console.log('DESKTOP_INFO', JSON.stringify(info));
    rec('飞牛桌面上出现 Adminer 快捷方式图标', info.adminer.found && !!info.adminer.rect, JSON.stringify(info.adminer.rect));
    rec('飞牛桌面上出现 Jellyfin 影音快捷方式图标', info.jellyfin.found && !!info.jellyfin.rect, JSON.stringify(info.jellyfin.rect));
    rec('桌面图标引用了本应用生成的图标文件（dk-1panel-adminer-w1cn-p9850）', info.adminer.iconRefs.join(' ').indexOf('dk-1panel-adminer-w1cn-p9850') >= 0 || info.adminer.html.indexOf('dk-1panel-adminer-w1cn-p9850') >= 0, info.adminer.html.slice(0, 300));
    rec('应用主图标「docker快捷方式」仍在桌面', info.app.found, '');

    const iconFetch = await page.evaluate(async () => {
      const out = {};
      for (const f of ['dk-1panel-adminer-w1cn-p9850_64.png', 'dk-1panel-adminer-w1cn-p9850_256.png']) {
        const r = await fetch('/app-center-static/serviceicon/docker2link/ui/images/' + f, { cache: 'no-store' });
        const b = await r.blob();
        const u = new Uint8Array(await b.arrayBuffer());
        out[f] = { status: r.status, type: r.headers.get('content-type') || '', size: b.size, png: u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4e && u[3] === 0x47 };
      }
      return out;
    });
    rec('桌面静态图标资源为提取到的 Adminer 图标 PNG（1228 字节）', Object.values(iconFetch).every((x) => x.status === 200 && /image\/png/.test(x.type) && x.png && x.size === 1228), JSON.stringify(iconFetch));
    await page.screenshot({ path: SHOTS + '/v104-17-desktop-shortcuts.png' });

    // ---- 3. 清理测试快捷方式并重开桌面确认消失 ----
    await page.goto(APP, { waitUntil: 'load' });
    await page.waitForFunction(() => document.getElementById('loading-state') && document.getElementById('loading-state').hidden === true, null, { timeout: 15000 });
    for (const title of ['1Panel-adminer-w1cn', 'Jellyfin 影音']) {
      const card = page.locator('#card-grid .card').filter({ hasText: title }).first();
      await card.locator('[data-act="delete"]').click();
      await page.waitForSelector('#modal-del:not([hidden])');
      await page.click('#btn-del-confirm');
      await page.waitForSelector('#modal-del', { state: 'hidden', timeout: 15000 });
      await page.waitForFunction((t) => !Array.from(document.querySelectorAll('#card-grid .card')).some((c) => (c.querySelector('.card-title') || {}).textContent === t), title, { timeout: 15000 });
    }
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => document.getElementById('loading-state') && document.getElementById('loading-state').hidden === true && !document.querySelector('#card-grid .card[data-service^="docker2link."]'), null, { timeout: 15000 });

    await page.goto(BASE + '/', { waitUntil: 'load' });
    await page.waitForFunction(() => document.body.innerText.indexOf('docker快捷方式') >= 0, null, { timeout: 25000 });
    await page.waitForTimeout(2500);
    const after = await page.evaluate(() => ({
      hasAdminer: document.body.innerText.indexOf('1Panel-adminer-w1cn') >= 0 || Array.from(document.querySelectorAll('[title]')).some((x) => x.getAttribute('title') === '1Panel-adminer-w1cn'),
      hasJellyfin: document.body.innerText.indexOf('Jellyfin 影音') >= 0 || Array.from(document.querySelectorAll('[title]')).some((x) => x.getAttribute('title') === 'Jellyfin 影音'),
      hasApp: document.body.innerText.indexOf('docker快捷方式') >= 0,
    }));
    rec('清理后重新打开桌面：快捷方式图标已消失', !after.hasAdminer && !after.hasJellyfin, JSON.stringify(after));
    rec('清理后应用主图标「docker快捷方式」仍在桌面', after.hasApp, '');
    rec('飞牛桌面页面无 JS 异常', errs.length === 0, errs.join(' | ').slice(0, 300));
    await page.screenshot({ path: SHOTS + '/v104-18-desktop-after-cleanup.png' });
  } catch (err) {
    rec('桌面验证执行异常', false, err && err.stack ? err.stack : String(err));
    try { await page.screenshot({ path: SHOTS + '/v104-error-desktop.png' }); } catch (_e) { /* ignore */ }
  } finally {
    fs.writeFileSync(OUT, JSON.stringify({ at: new Date().toISOString(), results, errs }, null, 2), 'utf8');
    await browser.close();
  }
  process.exitCode = results.some((r) => !r.ok) ? 1 : 0;
})();
