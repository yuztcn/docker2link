'use strict';
// 登录飞牛 NAS 并保存浏览器登录态，供 e2e.js / desktop-check.js 等脚本复用。
// 凭据只从环境变量读取，不写入任何文件：
//   NAS_BASE（可选，默认 http://192.168.1.2:5666）
//   NAS_USER / NAS_PASS（必填）
//   D2L_STATE（可选，登录态保存路径，默认系统临时目录下 d2l-state.json）
//   CHROME_PATH（可选，本机 Chrome 可执行文件路径）
const { chromium } = require('playwright-core');
const os = require('os');
const path = require('path');

const CHROME = process.env.CHROME_PATH || 'C:/Users/Administrator/AppData/Local/Google/Chrome/Application/chrome.exe';
const BASE = process.env.NAS_BASE || 'http://192.168.1.2:5666';
const USER = process.env.NAS_USER || '';
const PASS = process.env.NAS_PASS || '';
const STATE = process.env.D2L_STATE || path.join(os.tmpdir(), 'd2l-state.json');

if (!USER || !PASS) {
  console.error('请先设置环境变量 NAS_USER 与 NAS_PASS 后再运行本脚本。');
  process.exit(2);
}

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars'],
  });
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(800);
  await page.fill('input[placeholder="用户名"]', USER);
  await page.fill('input[placeholder="密码"]', PASS);
  await page.click('button:has-text("登录")');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1200);
  console.log('login url:', page.url());
  await ctx.storageState({ path: STATE });
  console.log('storage state saved to:', STATE);
  await page.goto(BASE + '/app/docker2link/', { waitUntil: 'load' });
  await page.waitForTimeout(1000);
  console.log('app title:', await page.title());
  await browser.close();
})().catch((e) => { console.error('ERR', e); process.exit(1); });
