'use strict';
// 验证飞牛桌面上的快捷方式图标（真实桌面页面，复用已登录状态）
const { chromium } = require('playwright-core');
const fs = require('fs');

const CHROME = process.env.CHROME_PATH || 'C:/Users/Administrator/AppData/Local/Google/Chrome/Application/chrome.exe';
const STATE = process.env.D2L_STATE || require('path').join(require('os').tmpdir(), 'd2l-state.json');
const BASE = 'http://192.168.1.2:5666';
const SHOTS = process.env.D2L_SHOTS || require('path').resolve(__dirname, '..', 'screenshots');
require('fs').mkdirSync(SHOTS, { recursive: true });
const OUT = process.env.D2L_OUT || require('path').resolve(__dirname, '..', 'desktop-check.json');
const mode = process.argv[2] || 'with-shortcuts';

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
  const ctx = await browser.newContext({
    viewport: { width: 1400, height: 900 },
    deviceScaleFactor: 1,
    storageState: STATE,
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  try {
    await page.goto(BASE + '/', { waitUntil: 'load' });
    await page.waitForFunction(() => document.body.innerText.indexOf('docker快捷方式') >= 0, null, { timeout: 25000 });
    await page.waitForTimeout(2500);

    const info = await page.evaluate(() => {
      const titles = ['docker快捷方式', 'Adminer 数据库管理', 'Jellyfin 影音', '私有测试'];
      const out = {};
      for (const t of titles) {
        const labels = Array.from(document.querySelectorAll('[title]')).filter((x) => x.getAttribute('title') === t);
        const first = labels[0] || null;
        let btn = first ? (first.closest('[role="button"]') || first.closest('button') || first.parentElement) : null;
        let html = btn ? btn.outerHTML : '';
        out[t] = {
          found: !!first,
          labelCount: labels.length,
          bgMatch: (html.match(/url\(([^)]+)\)/g) || []).slice(0, 4),
          imgSrc: (html.match(/<img[^>]+src="([^"]+)"/) || []).slice(1, 3),
          htmlLen: html.length,
          htmlSnippet: html.slice(0, 900),
          rect: btn ? (() => { const r = btn.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), w: Math.round(r.width), h: Math.round(r.height), left: Math.round(r.x), top: Math.round(r.y) }; })() : null,
        };
      }
      out.textHas = {
        adminer: document.body.innerText.indexOf('Adminer 数据库管理') >= 0,
        jellyfin: document.body.innerText.indexOf('Jellyfin 影音') >= 0,
        privateTest: document.body.innerText.indexOf('私有测试') >= 0,
      };
      return out;
    });
    console.log('INFO', JSON.stringify(info));

    if (mode === 'with-shortcuts') {
      rec('飞牛桌面上出现「Adminer 数据库管理」快捷方式', info['Adminer 数据库管理'].found && info['Adminer 数据库管理'].rect, JSON.stringify(info['Adminer 数据库管理'].rect));
      rec('飞牛桌面上出现「Jellyfin 影音」快捷方式', info['Jellyfin 影音'].found && info['Jellyfin 影音'].rect, JSON.stringify(info['Jellyfin 影音'].rect));
      rec('已删除的「私有测试」不出现在桌面', !info['私有测试'].found && !info.textHas.privateTest, '');
      const iconInfo = info['Adminer 数据库管理'].bgMatch.concat(info['Adminer 数据库管理'].imgSrc).join(' ');
      rec('桌面图标引用了本应用生成的图标文件', iconInfo.indexOf('dk-1panel-adminer-w1cn-p9850') >= 0, iconInfo.slice(0, 300));
      await page.screenshot({ path: SHOTS + '/15-desktop-with-shortcuts.png' });

      // 点击桌面图标（open_type=iframe）验证打开行为
      const r = info['Adminer 数据库管理'].rect;
      if (r && r.w <= 200) {
        const before = ctx.pages().length;
        await page.mouse.click(r.x, r.y);
        await page.waitForTimeout(3500);
        const pagesNow = ctx.pages();
        const newPages = pagesNow.filter((p) => p !== page);
        const frameUrls = [];
        for (const p of pagesNow) {
          const urls = await p.evaluate(() => {
            const list = [location.href];
            document.querySelectorAll('iframe').forEach((f) => { if (f.src) list.push(f.src); });
            return list;
          }).catch(() => []);
          frameUrls.push(...urls.filter((u) => u.indexOf('9850') >= 0 || u.indexOf('docker2link') >= 0));
        }
        rec('点击桌面图标（窗口内打开）打开了目标地址（新标签页或内嵌 iframe）',
          frameUrls.some((u) => u.indexOf('192.168.1.2:9850/?server=mysql') >= 0) || newPages.some((p) => p.url().indexOf(':9850') >= 0),
          'newPages=' + JSON.stringify(newPages.map((p) => p.url())) + ', frameUrls=' + JSON.stringify(frameUrls));
        if (newPages.length) {
          const np = newPages[0];
          await np.waitForLoadState('domcontentloaded').catch(() => {});
          await np.waitForTimeout(800);
          await np.screenshot({ path: SHOTS + '/16-desktop-open-target.png' });
          console.log('NEWPAGE', np.url(), await np.title().catch(() => ''));
        } else {
          await page.screenshot({ path: SHOTS + '/16-desktop-open-target.png' });
        }
        console.log('pagesBefore=' + before + ' pagesAfter=' + pagesNow.length);
      }
    } else {
      rec('重开桌面后快捷方式图标已消失', !info['Adminer 数据库管理'].found && !info['Jellyfin 影音'].found, '');
      rec('应用主图标「docker快捷方式」仍在桌面', info['docker快捷方式'].found, '');
      await page.screenshot({ path: SHOTS + '/18-desktop-after-cleanup.png' });
    }
    rec('桌面页面无 JS 异常', errs.length === 0, errs.join(' | ').slice(0, 300));
  } catch (err) {
    rec('桌面检查执行异常', false, err && err.stack ? err.stack : String(err));
    try { await page.screenshot({ path: SHOTS + '/error-desktop-' + mode + '.png' }); } catch (_e) { /* ignore */ }
  } finally {
    fs.writeFileSync(OUT.replace('.json', '-' + mode + '.json'), JSON.stringify({ mode, at: new Date().toISOString(), results }, null, 2), 'utf8');
    await browser.close();
  }
  process.exitCode = results.some((r) => !r.ok) ? 1 : 0;
})();
