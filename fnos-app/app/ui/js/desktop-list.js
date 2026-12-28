// 快捷方式卡片列表：加载、渲染与显示开关/复制地址操作。

import { $, esc, tintOf, firstChar, copyText } from './dom.js';
import { request } from './api.js';
import { toast } from './ui.js';

export const desktopState = { items: [] };

export function findItem(service) {
  for (let i = 0; i < desktopState.items.length; i++) {
    if (desktopState.items[i].service === service) return desktopState.items[i];
  }
  return null;
}

export function replaceItem(item) {
  if (!item) return;
  for (let i = 0; i < desktopState.items.length; i++) {
    if (desktopState.items[i].service === item.service) {
      desktopState.items[i] = item;
      return;
    }
  }
  desktopState.items.push(item);
}

function cardHtml(it) {
  const on = !!it.onDesktop;
  let kindTag = it.kind === 'docker'
    ? '<span class="tag ok" title="' + esc(it.container || '') + '">' + esc(it.container || 'Docker') + '</span>'
    : '<span class="tag app">自定义</span>';
  if (it.external) kindTag += '<span class="tag ext" title="由其它应用创建的 Docker 容器快捷方式，可直接在这里管理">其它应用</span>';
  const openTag = it.openType === 'iframe' ? '窗口内打开' : '新标签打开';
  const fallbackTint = tintOf(it.service || it.title);
  return '' +
    '<article class="card' + (on ? '' : ' off') + '" data-service="' + esc(it.service) + '">' +
      '<div class="card-icon">' +
        '<img src="' + esc(it.iconUrl) + '" alt="" loading="lazy" data-icon-img>' +
        '<div class="card-fallback" style="background:' + fallbackTint + '" hidden>' + esc(firstChar(it.title)) + '</div>' +
      '</div>' +
      '<div class="card-info">' +
        '<div class="card-name-row">' +
          '<div class="card-title" title="' + esc(it.title) + '">' + esc(it.title) + '</div>' +
          '<div class="card-tools">' +
            '<button type="button" class="tool-btn" data-act="edit" data-service="' + esc(it.service) + '" title="编辑" aria-label="编辑">' +
              '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">' +
                '<path d="M11.1 2.3l2.6 2.6-8 8-3.2.6.6-3.2 8-8z"/><path d="M9.6 3.8l2.6 2.6"/>' +
              '</svg>' +
            '</button>' +
            '<button type="button" class="tool-btn danger" data-act="delete" data-service="' + esc(it.service) + '" title="移除" aria-label="移除">' +
              '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">' +
                '<path d="M2.6 4.3h10.8M6.2 4.3V2.9h3.6v1.4M4 4.3l.6 8.6h6.8l.6-8.6M6.6 6.8v4M9.4 6.8v4"/>' +
              '</svg>' +
            '</button>' +
          '</div>' +
        '</div>' +
        '<div class="card-url-row">' +
          '<a class="card-url" href="' + esc(it.url) + '" target="_blank" rel="noopener noreferrer" title="' + esc(it.url) + '">' + esc(it.url) + '</a>' +
          '<button type="button" class="tool-btn copy-btn" data-act="copy" data-service="' + esc(it.service) + '" title="复制地址" aria-label="复制地址">' +
            '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">' +
              '<rect x="5.4" y="5.4" width="8" height="8" rx="1.4"/><path d="M3.2 10.4V3.8c0-.8.6-1.4 1.4-1.4h6.2"/>' +
            '</svg>' +
          '</button>' +
          '<button type="button" class="sw' + (on ? ' on' : '') + '" data-act="toggle" data-service="' + esc(it.service) + '" role="switch" aria-checked="' + (on ? 'true' : 'false') + '" title="桌面显示">' +
            '<span class="sw-track"><i></i></span><span>桌面显示</span>' +
          '</button>' +
        '</div>' +
        '<div class="card-tags">' + kindTag + '<span class="tag mute">' + openTag + '</span></div>' +
      '</div>' +
    '</article>';
}

export function renderList() {
  const grid = $('card-grid');
  const items = desktopState.items || [];
  $('count-text').textContent = items.length + ' 个图标';
  $('loading-state').hidden = true;
  if (!items.length) {
    grid.innerHTML = '';
    $('empty-state').hidden = false;
    return;
  }
  $('empty-state').hidden = true;
  grid.innerHTML = items.map(cardHtml).join('');
  const imgs = grid.querySelectorAll('[data-icon-img]');
  for (let i = 0; i < imgs.length; i++) {
    (function (img) {
      const fb = img.parentNode.querySelector('.card-fallback');
      const fail = function () {
        img.style.display = 'none';
        if (fb) fb.hidden = false;
      };
      img.addEventListener('error', fail);
      img.addEventListener('load', function () {
        if (img.naturalWidth > 0 && img.naturalWidth <= 8) fail();
      });
    })(imgs[i]);
  }
}

export function loadDesktop() {
  return request('GET', 'api/desktop').then(function (d) {
    desktopState.items = d.items || [];
    renderList();
    return d;
  }, function (err) {
    $('loading-state').hidden = false;
    $('loading-state').textContent = '读取快捷方式失败：' + err.message;
    $('empty-state').hidden = true;
    return null;
  });
}

export function toggleShortcut(service, btn) {
  const it = findItem(service);
  if (!it || (btn && btn.disabled)) return;
  const next = !it.onDesktop;
  if (btn) btn.disabled = true;
  request('POST', 'api/desktop/toggle', { service: service, app: it.app || '', on: next }).then(function (d) {
    replaceItem(d.item);
    renderList();
    toast(next ? '已显示到桌面，重开飞牛桌面后生效' : '已从桌面隐藏，重开飞牛桌面后生效');
  }, function (err) {
    if (btn) btn.disabled = false;
    toast('操作失败：' + err.message);
  });
}

export function copyShortcutUrl(service) {
  const it = findItem(service);
  if (!it) return;
  copyText(it.url).then(function (ok) { toast(ok ? '已复制地址' : '复制失败，请手动复制'); });
}
