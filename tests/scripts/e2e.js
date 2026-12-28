'use strict';
// 端到端 UI 测试（Playwright + 本机 Chrome headless，复用已登录的飞牛状态）
// 适配 docker2link 1.0.4：
//   - 点击容器后自动填入容器名、自动提取并预览容器图标（PNG/ICO/GIF/data: 图标）
//   - 提取不到时如实提示并使用默认生成图标
//   - 自定义图标上传后随快捷方式保存
//   - 兼容飞牛桌面上由其它应用创建的 Docker 容器快捷方式（如牛管家）
// 用法：node e2e.js phase1 | phase2 | cleanup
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
const OUT = process.env.D2L_OUT || path.resolve(__dirname, '..', 'e2e-104-' + (process.argv[2] || 'run') + '.json');

const phase = process.argv[2] || 'phase1';
const results = [];
const consoleErrors = [];

// 仅清理本应用由本测试脚本创建的条目（不触碰真实用户条目与其它应用的快捷方式）
const TEST_SERVICES = [
  'docker2link.docker.1Panel-adminer-w1cn-p9850',
  'docker2link.custom.192-168-10-2-8096',
  'docker2link.custom.192-168-1-200-8800-search-q-de',
];

function rec(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail === undefined ? '' : String(detail) });
  console.log((ok ? '[PASS] ' : '[FAIL] ') + name + (detail ? ' :: ' + detail : ''));
}

async function shot(page, name) {
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SHOTS, name) });
  return name;
}

async function toastText(page) {
  return (await page.locator('#toast').textContent()) || '';
}

const OWN_CARD = '.card[data-service^="docker2link."]';

async function ownCount(page) {
  return await page.locator(OWN_CARD).count();
}

async function waitOwnCount(page, want) {
  await page.waitForFunction((w) => document.querySelectorAll('.card[data-service^="docker2link."]').length === w, want, { timeout: 15000 });
}

async function waitCardTitle(page, title) {
  await page.waitForFunction((t) => Array.from(document.querySelectorAll('#card-grid .card')).some((c) => (c.querySelector('.card-title') || {}).textContent === t), title, { timeout: 15000 });
}

async function waitLoadingHidden(page) {
  await page.waitForFunction(() => document.getElementById('loading-state') && document.getElementById('loading-state').hidden === true, null, { timeout: 15000 });
  await page.waitForTimeout(300);
}

async function openAdd(page) {
  await page.click('#btn-add');
  await page.waitForSelector('#modal-add:not([hidden])');
  await page.waitForFunction(() => {
    const box = document.getElementById('container-list');
    return box && box.querySelector('.crow') && !/正在读取/.test(box.textContent);
  }, null, { timeout: 15000 });
}

async function selectContainer(page, cname) {
  await page.click('#container-list .crow[data-cname="' + cname + '"]');
  await page.waitForFunction((name) => document.getElementById('add-title').value === name, cname, { timeout: 8000 });
}

async function waitContainerIcon(page, cname) {
  await page.waitForFunction((name) => {
    const img = document.getElementById('add-icon-img');
    if (!img || img.hidden || !img.complete || img.naturalWidth <= 8) return false;
    const src = img.getAttribute('src') || '';
    return src.indexOf('container-icon') >= 0 && decodeURIComponent(src).indexOf(name) >= 0;
  }, cname, { timeout: 15000 });
}

async function waitHint(page, keyword, timeout) {
  await page.waitForFunction((kw) => (document.getElementById('add-icon-state').textContent || '').indexOf(kw) >= 0, keyword, { timeout: timeout || 10000 });
}

// 读取当前“添加弹窗”图标预览状态，并实际请求预览图读取响应头与字节
async function addIconInfo(page) {
  return await page.evaluate(async () => {
    const img = document.getElementById('add-icon-img');
    const src = img.getAttribute('src') || '';
    let bytes = null;
    if (src.indexOf('container-icon') >= 0) {
      try {
        const r = await fetch(src, { cache: 'no-store' });
        const b = await r.blob();
        const u = new Uint8Array(await b.arrayBuffer());
        bytes = {
          ok: r.ok,
          size: b.size,
          type: r.headers.get('content-type') || '',
          source: r.headers.get('x-icon-source') || '',
          png: u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4e && u[3] === 0x47,
        };
      } catch (e) {
        bytes = { error: String(e) };
      }
    }
    return {
      title: document.getElementById('add-title').value,
      url: document.getElementById('add-url').value,
      src: src.slice(0, 120),
      imgHidden: img.hidden,
      complete: img.complete,
      w: img.naturalWidth,
      h: img.naturalHeight,
      hint: (document.getElementById('add-icon-state').textContent || '').trim(),
      clearHidden: document.getElementById('add-icon-clear').hidden,
      bytes: bytes,
    };
  });
}

async function cardIconBytes(page, title) {
  return await page.evaluate(async (t) => {
    const c = Array.from(document.querySelectorAll('#card-grid .card')).find((x) => (x.querySelector('.card-title') || {}).textContent === t);
    if (!c) return null;
    const i = c.querySelector('[data-icon-img]');
    if (!i) return null;
    const r = await fetch(i.getAttribute('src'), { cache: 'no-store' });
    const b = await r.blob();
    const u = new Uint8Array(await b.arrayBuffer());
    return {
      ok: r.ok,
      size: b.size,
      type: r.headers.get('content-type') || '',
      png: u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4e && u[3] === 0x47,
      imgW: i.naturalWidth,
    };
  }, title);
}

async function cleanupTestServices(page) {
  return await page.evaluate(async (svcs) => {
    const d = await (await fetch('api/desktop', { headers: { Accept: 'application/json' } })).json();
    const items = (d && d.items) || [];
    const removed = [];
    for (const svc of svcs) {
      const it = items.find((x) => x.service === svc && (!x.app || x.app === 'docker2link'));
      if (!it) continue;
      const r = await fetch('api/desktop?service=' + encodeURIComponent(svc) + '&app=docker2link', { method: 'DELETE', headers: { Accept: 'application/json' } });
      removed.push(svc + ':' + r.status);
    }
    return removed;
  }, TEST_SERVICES);
}

async function deleteAllOwnCards(page) {
  let n = await ownCount(page);
  while (n > 0) {
    const card = page.locator(OWN_CARD).first();
    await card.locator('[data-act="delete"]').click();
    await page.waitForSelector('#modal-del:not([hidden])');
    await page.click('#btn-del-confirm');
    await page.waitForSelector('#modal-del', { state: 'hidden', timeout: 15000 });
    await page.waitForFunction((want) => document.querySelectorAll('.card[data-service^="docker2link."]').length === want, n - 1, { timeout: 15000 });
    n = await ownCount(page);
  }
  return n;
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
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
  const apiCalls = [];
  page.on('response', (r) => {
    const u = r.url();
    if (u.indexOf('/api/') >= 0) apiCalls.push({ method: r.request().method(), url: u.replace(BASE, ''), status: r.status() });
  });

  try {
    if (phase === 'phase1') {
      await page.goto(APP, { waitUntil: 'load' });
      await page.waitForSelector('#card-grid', { state: 'attached' });
      await waitLoadingHidden(page);

      // 0. 准备：清理上次遗留的测试条目
      const removed = await cleanupTestServices(page);
      if (removed.length) {
        await page.reload({ waitUntil: 'load' });
        await waitLoadingHidden(page);
      }

      // 1. 初始列表（外部快捷方式可管理，本应用无遗留测试条目）
      const extIds = await page.evaluate(() => Array.from(document.querySelectorAll('#card-grid .card')).map((c) => c.getAttribute('data-service')));
      const extCards = await page.evaluate(() => Array.from(document.querySelectorAll('#card-grid .card')).filter((c) => !(c.getAttribute('data-service') || '').startsWith('docker2link.')).map((c) => ({
        svc: c.getAttribute('data-service'),
        title: (c.querySelector('.card-title') || {}).textContent,
        tags: Array.from(c.querySelectorAll('.card-tags .tag')).map((t) => t.textContent),
      })));
      const own0 = await ownCount(page);
      rec('初始列表加载正常（本应用无遗留测试条目）', own0 === 0, 'own=' + own0 + ', all=' + extIds.length);
      rec('其它应用创建的 Docker 快捷方式可显示且带“其它应用”标签', extCards.every((c) => c.tags.indexOf('其它应用') >= 0 && c.title), JSON.stringify(extCards));
      await shot(page, 'v104-01-list-initial.png');
      await ctx.storageState({ path: STATE });

      // 2. 打开添加弹窗
      await openAdd(page);
      const crowCount = await page.locator('#container-list .crow').count();
      const runDots = await page.locator('#container-list .crow-dot.run').count();
      rec('容器列表加载（13 个，运行中标记存在）', crowCount >= 10 && runDots >= 5, 'rows=' + crowCount + ', runningDots=' + runDots);
      const hint0 = (await page.locator('#add-name-hint').innerText()).trim();
      const ph0 = await page.getAttribute('#add-title', 'placeholder');
      rec('默认页签为“从容器添加”，名称提示“选择容器后自动填入，可修改”', hint0 === '选择容器后自动填入，可修改' && ph0 === '图标名称', 'hint=' + hint0 + ', placeholder=' + ph0);
      await shot(page, 'v104-02-add-docker.png');

      // 3. 未选容器直接提交 -> 提示
      await page.click('#btn-add-submit');
      await page.waitForTimeout(200);
      const t1 = (await toastText(page)).trim();
      rec('未选容器提交给出提示', t1.indexOf('请先选择要添加的容器') >= 0, 'toast=' + t1);

      // 4. 搜索过滤
      await page.fill('#container-search', 'adminer');
      await page.waitForTimeout(200);
      const filtered = await page.locator('#container-list .crow').count();
      rec('容器搜索过滤生效', filtered === 1, 'filtered=' + filtered);
      await page.fill('#container-search', '');
      await page.waitForTimeout(200);

      // 5. 选中 Adminer：自动填名称 + 自动提取图标（HTML data:image/gif favicon 解码为 PNG）
      await selectContainer(page, '1Panel-adminer-w1cn');
      const autoUrl = await page.inputValue('#add-url');
      const chipText = (await page.locator('#port-chips').innerText()).replace(/\s+/g, ' ').trim();
      const chipCount = await page.locator('#port-chips .chip').count();
      const selectedRow = await page.locator('#container-list .crow.on').count();
      rec('选择容器后自动填入容器名称', (await page.inputValue('#add-title')) === '1Panel-adminer-w1cn', 'title=' + (await page.inputValue('#add-title')));
      rec('选择容器后自动填入地址', autoUrl === 'http://192.168.1.2:9850/', 'url=' + autoUrl);
      rec('映射端口 chips 显示', chipCount === 1 && chipText.indexOf('9850') >= 0, 'chips=' + chipText);
      rec('容器行选中高亮', selectedRow === 1, '');
      await waitContainerIcon(page, '1Panel-adminer-w1cn');
      await waitHint(page, '已自动提取', 8000);
      const adminerIcon = await addIconInfo(page);
      rec('Adminer 图标预览加载（256×256，来自容器图标接口）', !adminerIcon.imgHidden && adminerIcon.complete && adminerIcon.w === 256 && adminerIcon.src.indexOf('container-icon') >= 0, JSON.stringify({ w: adminerIcon.w, h: adminerIcon.h, src: adminerIcon.src }));
      rec('Adminer 提取到真实站点图标（GIF favicon 解码，PNG 1228 字节）', !!adminerIcon.bytes && adminerIcon.bytes.ok && adminerIcon.bytes.source === 'favicon' && adminerIcon.bytes.png && adminerIcon.bytes.size === 1228, JSON.stringify(adminerIcon.bytes));
      rec('图标提示为“已自动提取容器图标”', adminerIcon.hint === '已自动提取容器图标，点击左侧可自定义', adminerIcon.hint);
      await shot(page, 'v104-03-adminer-selected.png');

      // 6. 切换到 searxng：名称/地址/图标一并更新（PNG favicon）
      await selectContainer(page, 'searxng');
      await waitContainerIcon(page, 'searxng');
      await waitHint(page, '已自动提取', 8000);
      const searxIcon = await addIconInfo(page);
      rec('切换容器后名称同步更新为 searxng', searxIcon.title === 'searxng' && searxIcon.url === 'http://192.168.1.2:8800/', 'title=' + searxIcon.title + ', url=' + searxIcon.url);
      rec('searxng 提取到真实站点图标（favicon 5036 字节）', !!searxIcon.bytes && searxIcon.bytes.source === 'favicon' && searxIcon.bytes.png && searxIcon.bytes.size === 5036, JSON.stringify(searxIcon.bytes));

      // 7. 选择无响应端口的 python：如实提示并使用默认图标
      await selectContainer(page, 'python');
      await waitContainerIcon(page, 'python');
      await waitHint(page, '未提取到容器图标', 15000);
      const pyIcon = await addIconInfo(page);
      rec('无图标容器提示“未提取到容器图标，已使用默认图标”', pyIcon.hint.indexOf('未提取到容器图标，已使用默认图标') >= 0 && pyIcon.bytes && pyIcon.bytes.source === 'generated' && pyIcon.w === 256, 'hint=' + pyIcon.hint + ', bytes=' + JSON.stringify(pyIcon.bytes));
      await shot(page, 'v104-04-python-default-icon.png');

      // 8. 手动修改标题后切换容器：保留手动标题；关闭重开后恢复自动填充
      await selectContainer(page, '1Panel-adminer-w1cn');
      await waitContainerIcon(page, '1Panel-adminer-w1cn');
      await waitHint(page, '已自动提取', 8000);
      await page.fill('#add-title', '我的手动标题');
      await page.click('#container-list .crow[data-cname="searxng"]');
      await page.waitForTimeout(700);
      const keptTitle = await page.inputValue('#add-title');
      rec('手动修改的标题在切换容器时保留', keptTitle === '我的手动标题', 'title=' + keptTitle);
      await page.click('#modal-add [data-close]');
      await page.waitForSelector('#modal-add', { state: 'hidden', timeout: 8000 });
      await openAdd(page);
      await selectContainer(page, '1Panel-adminer-w1cn');
      await waitContainerIcon(page, '1Panel-adminer-w1cn');
      await waitHint(page, '已自动提取', 8000);
      rec('重新打开添加弹窗后标题恢复自动填充为容器名', (await page.inputValue('#add-title')) === '1Panel-adminer-w1cn', 'title=' + (await page.inputValue('#add-title')));

      // 9. 提交容器快捷方式
      await page.click('#btn-add-submit');
      await page.waitForSelector('#modal-add', { state: 'hidden', timeout: 15000 });
      await waitCardTitle(page, '1Panel-adminer-w1cn');
      await page.waitForFunction(() => {
        const c = Array.from(document.querySelectorAll('#card-grid .card')).find((x) => (x.querySelector('.card-title') || {}).textContent === '1Panel-adminer-w1cn');
        if (!c) return false;
        const i = c.querySelector('[data-icon-img]');
        return i && i.complete && i.naturalWidth > 8 && !i.hidden;
      }, null, { timeout: 15000 });
      const dockerSvc = await page.locator('#card-grid .card').filter({ hasText: '1Panel-adminer-w1cn' }).first().getAttribute('data-service');
      rec('容器快捷方式卡片出现（名称自动取容器名）', true, 'title=1Panel-adminer-w1cn');
      rec('service 命名符合 docker2link.docker.<容器>-p<端口>', dockerSvc === 'docker2link.docker.1Panel-adminer-w1cn-p9850', 'service=' + dockerSvc);
      const card1Icon = await cardIconBytes(page, '1Panel-adminer-w1cn');
      rec('保存后卡片图标与提取的容器图标一致（PNG 1228 字节）', !!card1Icon && card1Icon.ok && card1Icon.png && card1Icon.size === 1228 && /image\/png/.test(card1Icon.type), JSON.stringify(card1Icon));
      await shot(page, 'v104-05-list-one-docker.png');

      // 10. 自定义页签：校验必填，再添加两条
      await openAdd(page);
      await page.click('.tab[data-tab="custom"]');
      await page.waitForTimeout(200);
      const hintCustom = (await page.locator('#add-name-hint').innerText()).trim();
      const phCustom = await page.getAttribute('#add-title', 'placeholder');
      rec('自定义页签提示与占位符切换', hintCustom === '必填，最多 200 字' && phCustom === '比如 Jellyfin 影音', 'hint=' + hintCustom + ', ph=' + phCustom);
      await page.fill('#add-url', 'http://192.168.10.2:8096/');
      await page.click('#btn-add-submit');
      await page.waitForTimeout(200);
      const t2 = (await toastText(page)).trim();
      rec('自定义模式未填名称给出提示', t2.indexOf('请填写名称') >= 0, 'toast=' + t2);

      await page.fill('#add-title', 'Jellyfin 影音');
      await page.waitForTimeout(150);
      await shot(page, 'v104-06-add-custom.png');
      await page.click('#btn-add-submit');
      await page.waitForSelector('#modal-add', { state: 'hidden', timeout: 15000 });
      await waitOwnCount(page, 2);
      await waitCardTitle(page, 'Jellyfin 影音');
      const c2 = (await page.locator('#card-grid .card').filter({ hasText: 'Jellyfin 影音' }).first().innerText()).replace(/\s+/g, ' ');
      rec('自定义快捷方式卡片出现', c2.indexOf('Jellyfin 影音') >= 0 && c2.indexOf('自定义') >= 0 && c2.indexOf('新标签打开') >= 0, 'card=' + c2.slice(0, 160));

      await openAdd(page);
      await page.click('.tab[data-tab="custom"]');
      await page.waitForTimeout(150);
      await page.fill('#add-title', '私有测试');
      await page.fill('#add-url', 'http://192.168.1.2:8800/search?q=demo');
      await page.locator('#modal-add label.radio-line').filter({ hasText: '在飞牛窗口内打开' }).click();
      await page.locator('#modal-add label.check-line').click();
      await page.click('#btn-add-submit');
      await page.waitForSelector('#modal-add', { state: 'hidden', timeout: 15000 });
      await waitOwnCount(page, 3);
      await waitCardTitle(page, '私有测试');
      await page.waitForFunction(() => {
        const imgs = Array.from(document.querySelectorAll('#card-grid [data-icon-img]'));
        return imgs.length >= 3 && imgs.every((i) => i.complete && i.naturalWidth > 0);
      }, null, { timeout: 20000 });
      const c3 = (await page.locator('#card-grid .card').filter({ hasText: '私有测试' }).first().innerText()).replace(/\s+/g, ' ');
      const countText3 = (await page.locator('#count-text').innerText()).trim();
      const expectCount = (extCards.length + 3) + ' 个图标';
      rec('三条自有卡片与标签/计数正确', (await ownCount(page)) === 3 && countText3 === expectCount && c3.indexOf('窗口内打开') >= 0, 'count=' + countText3 + ', card=' + c3.slice(0, 160));
      rec('卡片 URL 带路径与查询参数', c3.indexOf('http://192.168.1.2:8800/search?q=demo') >= 0, '');
      await shot(page, 'v104-07-list-three.png');

      // 11. 重复添加同一容器 -> 更新而非新增
      await openAdd(page);
      await selectContainer(page, '1Panel-adminer-w1cn');
      await waitContainerIcon(page, '1Panel-adminer-w1cn');
      await page.fill('#add-title', 'Adminer 数据库');
      await page.click('#btn-add-submit');
      await page.waitForSelector('#modal-add', { state: 'hidden', timeout: 15000 });
      await page.waitForTimeout(900);
      const cardsAfterDup = await ownCount(page);
      const cardDup = (await page.locator('#card-grid .card').filter({ hasText: 'Adminer 数据库' }).first().innerText()).replace(/\s+/g, ' ');
      rec('重复添加同一容器为更新（不新增卡片，标题更新）', cardsAfterDup === 3 && cardDup.indexOf('Adminer 数据库') >= 0, 'cards=' + cardsAfterDup);
      await shot(page, 'v104-08-list-after-update.png');

      // 12. 刷新页面验证持久化
      await page.reload({ waitUntil: 'load' });
      await waitLoadingHidden(page);
      await page.waitForFunction(() => document.querySelectorAll('.card[data-service^="docker2link."]').length === 3, null, { timeout: 15000 });
      rec('刷新页面后三条自有快捷方式仍在', (await ownCount(page)) === 3, 'own=' + (await ownCount(page)));
    }

    if (phase === 'phase2') {
      await page.goto(APP, { waitUntil: 'load' });
      await waitLoadingHidden(page);
      await page.waitForFunction(() => document.querySelectorAll('.card[data-service^="docker2link."]').length === 3, null, { timeout: 15000 });
      await page.waitForFunction(() => {
        const imgs = Array.from(document.querySelectorAll('.card[data-service^="docker2link."] [data-icon-img]'));
        return imgs.length === 3 && imgs.every((i) => i.complete && i.naturalWidth > 0);
      }, null, { timeout: 15000 });

      // 1. 静态图标 URL（飞牛桌面直接引用的地址）应为提取到的 Adminer 图标
      const staticIcon = await page.evaluate(async () => {
        const r = await fetch('/app-center-static/serviceicon/docker2link/ui/images/dk-1panel-adminer-w1cn-p9850_64.png');
        const b = await r.blob();
        const u = new Uint8Array(await b.arrayBuffer());
        return { status: r.status, type: r.headers.get('content-type'), size: b.size, png: u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4e && u[3] === 0x47 };
      });
      rec('桌面静态图标 URL 可访问且为提取到的 PNG（1228 字节）', staticIcon.status === 200 && /image\/png/.test(staticIcon.type || '') && staticIcon.png && staticIcon.size === 1228, JSON.stringify(staticIcon));

      // 2. 编辑 Docker 快捷方式
      const dockerCard = page.locator('#card-grid .card').filter({ hasText: 'Adminer 数据库' }).first();
      await dockerCard.locator('[data-act="edit"]').click();
      await page.waitForSelector('#modal-edit:not([hidden])');
      await page.waitForTimeout(350);
      const editTitle = await page.inputValue('#edit-title');
      const editUrl = await page.inputValue('#edit-url');
      const editPreview = (await page.locator('#edit-preview').innerText()).trim();
      rec('编辑弹窗回填标题/地址/预览', editTitle === 'Adminer 数据库' && editUrl === 'http://192.168.1.2:9850/' && editPreview === editUrl, 'title=' + editTitle + ', url=' + editUrl + ', preview=' + editPreview);
      await shot(page, 'v104-09-edit-modal.png');

      await page.fill('#edit-title', 'Adminer 数据库管理');
      await page.fill('#edit-url', 'http://192.168.1.2:9850/?server=mysql');
      await page.waitForTimeout(150);
      const editPreview2 = (await page.locator('#edit-preview').innerText()).trim();
      rec('编辑时“会打开：”实时预览更新', editPreview2 === 'http://192.168.1.2:9850/?server=mysql', 'preview=' + editPreview2);
      await page.locator('#modal-edit label.radio-line').filter({ hasText: '在飞牛窗口内打开' }).click();
      await page.click('#btn-edit-submit');
      await page.waitForSelector('#modal-edit', { state: 'hidden', timeout: 15000 });
      await page.waitForFunction(() => {
        const c = Array.from(document.querySelectorAll('#card-grid .card')).find((x) => x.textContent.indexOf('Adminer 数据库管理') >= 0);
        return !!c && c.textContent.indexOf('窗口内打开') >= 0;
      }, null, { timeout: 15000 });
      const edited = (await page.locator('#card-grid .card').filter({ hasText: 'Adminer 数据库管理' }).first().innerText()).replace(/\s+/g, ' ');
      rec('保存编辑后标题/地址/打开方式更新', edited.indexOf('窗口内打开') >= 0 && edited.indexOf('9850/?server=mysql') >= 0, edited.slice(0, 200));
      await shot(page, 'v104-10-list-after-edit.png');

      // 3. 关闭“桌面显示”开关并验证刷新后保持
      const jf = page.locator('#card-grid .card').filter({ hasText: 'Jellyfin 影音' }).first();
      await jf.locator('[data-act="toggle"]').click();
      await page.waitForFunction(() => {
        const c = Array.from(document.querySelectorAll('#card-grid .card')).find((x) => x.textContent.indexOf('Jellyfin 影音') >= 0);
        return !!c && c.classList.contains('off');
      }, null, { timeout: 15000 });
      const toastOff = (await toastText(page)).trim();
      const ariaOff = await jf.locator('[data-act="toggle"]').getAttribute('aria-checked');
      rec('关闭桌面显示开关（卡片 .off + aria-checked=false + 提示）', toastOff.indexOf('已从桌面隐藏') >= 0 && ariaOff === 'false', 'toast=' + toastOff);
      await page.waitForTimeout(2500);
      await shot(page, 'v104-11-toggle-off.png');

      await page.reload({ waitUntil: 'load' });
      await waitLoadingHidden(page);
      await page.waitForFunction(() => document.querySelectorAll('.card[data-service^="docker2link."]').length === 3, null, { timeout: 15000 });
      const jfReload = page.locator('#card-grid .card').filter({ hasText: 'Jellyfin 影音' }).first();
      const wasOff = await jfReload.evaluate((el) => el.classList.contains('off'));
      rec('刷新后关闭状态保持（.off）', wasOff, '');
      await shot(page, 'v104-12-toggle-off-persisted.png');

      // 4. 重新打开桌面显示
      await jfReload.locator('[data-act="toggle"]').click();
      await page.waitForFunction(() => {
        const c = Array.from(document.querySelectorAll('#card-grid .card')).find((x) => x.textContent.indexOf('Jellyfin 影音') >= 0);
        return !!c && !c.classList.contains('off');
      }, null, { timeout: 15000 });
      const toastOn = (await toastText(page)).trim();
      rec('重新打开桌面显示开关', toastOn.indexOf('已显示到桌面') >= 0, 'toast=' + toastOn);

      // 5. 复制地址按钮
      await page.locator('#card-grid .card').filter({ hasText: 'Adminer 数据库管理' }).first().locator('[data-act="copy"]').click();
      await page.waitForTimeout(300);
      const toastCopy = (await toastText(page)).trim();
      rec('复制地址按钮给出反馈', toastCopy.indexOf('已复制地址') >= 0 || toastCopy.indexOf('复制失败') >= 0, 'toast=' + toastCopy);

      // 6. 重开飞牛桌面
      const popupPromise = ctx.waitForEvent('page', { timeout: 6000 }).catch(() => null);
      await page.click('#btn-reopen');
      const popup = await popupPromise;
      const toastReopen = (await toastText(page)).trim();
      let popupUrl = '';
      if (popup) { await popup.waitForLoadState('domcontentloaded').catch(() => {}); popupUrl = popup.url(); }
      rec('“重开飞牛桌面”打开新标签页或给出提示', (popup && popupUrl === BASE + '/') || toastReopen.indexOf('飞牛桌面') >= 0, 'popup=' + popupUrl + ', toast=' + toastReopen);
      if (popup) { await popup.close().catch(() => {}); }

      // 7. 移除确认框：文案、取消路径、确认移除
      const priv = page.locator('#card-grid .card').filter({ hasText: '私有测试' }).first();
      await priv.locator('[data-act="delete"]').click();
      await page.waitForSelector('#modal-del:not([hidden])');
      const delTitle = (await page.locator('#del-modal-title').innerText()).trim();
      const delText = (await page.locator('#del-text').innerText()).trim();
      rec('移除确认框文案正确（含名称/地址/不影响容器）', delTitle === '移除桌面图标' && delText.indexOf('「私有测试」') >= 0 && delText.indexOf('http://192.168.1.2:8800/search?q=demo') >= 0 && delText.indexOf('容器本身和它的数据都不受影响') >= 0, delText);
      await shot(page, 'v104-13-delete-confirm.png');
      await page.locator('#modal-del [data-close]').first().click();
      await page.waitForSelector('#modal-del', { state: 'hidden' });
      rec('移除确认框可取消（卡片数不变）', (await ownCount(page)) === 3, 'own=' + (await ownCount(page)));

      await priv.locator('[data-act="delete"]').click();
      await page.waitForSelector('#modal-del:not([hidden])');
      await page.click('#btn-del-confirm');
      await page.waitForSelector('#modal-del', { state: 'hidden', timeout: 15000 });
      await waitOwnCount(page, 2);
      const toastDel = (await toastText(page)).trim();
      rec('确认移除后卡片减少并提示', toastDel.indexOf('已移除「私有测试」') >= 0 && (await ownCount(page)) === 2, 'toast=' + toastDel);
      await page.waitForTimeout(2800);
      await shot(page, 'v104-14-list-after-delete.png');

      // 8. 刷新确认持久化
      await page.reload({ waitUntil: 'load' });
      await waitLoadingHidden(page);
      await waitOwnCount(page, 2);
      rec('删除后刷新页面仍为 2 个自有卡片', (await ownCount(page)) === 2, 'own=' + (await ownCount(page)));

      // 9. 通过界面清理剩下的两条自有快捷方式
      const extBefore = (await page.locator('#card-grid .card').count()) - (await ownCount(page));
      const left = await deleteAllOwnCards(page);
      const extAfter = await page.locator('#card-grid .card').count();
      rec('清理全部测试快捷方式（保留外部快捷方式）', left === 0 && extAfter === extBefore, 'ownLeft=' + left + ', extBefore=' + extBefore + ', extAfter=' + extAfter);
      await page.waitForTimeout(500);
      await shot(page, 'v104-15-cleanup.png');
    }

    if (phase === 'cleanup') {
      await page.goto(APP, { waitUntil: 'load' });
      await waitLoadingHidden(page);
      const removed = await cleanupTestServices(page);
      const left = await deleteAllOwnCards(page);
      await page.reload({ waitUntil: 'load' });
      await waitLoadingHidden(page);
      rec('清理所有测试快捷方式', (await ownCount(page)) === 0, 'left=' + left + ', removedApi=' + JSON.stringify(removed) + ', own=' + (await ownCount(page)));
      await shot(page, 'v104-16-cleanup-final.png');
    }

    const errs = consoleErrors.filter((e) => !/favicon|net::ERR_ABORTED/i.test(e));
    rec('浏览器控制台无 JS 错误', errs.length === 0, errs.join(' | ').slice(0, 500));
  } catch (err) {
    rec('测试脚本执行异常', false, err && err.stack ? err.stack : String(err));
    try { await shot(page, 'v104-error-' + phase + '.png'); } catch (_e) { /* ignore */ }
  } finally {
    fs.writeFileSync(OUT, JSON.stringify({ phase, at: new Date().toISOString(), results, apiCalls, consoleErrors }, null, 2), 'utf8');
    await browser.close();
  }
  const failed = results.filter((r) => !r.ok).length;
  process.exitCode = failed ? 1 : 0;
})();
