// 移除确认弹窗。

import { $ } from './dom.js';
import { request } from './api.js';
import { toast, openModal, closeModal } from './ui.js';
import { desktopState, findItem, renderList } from './desktop-list.js';

let deleting = null;

export function openDelete(service) {
  const it = findItem(service);
  if (!it) return;
  deleting = it;
  if (it.external) {
    $('del-text').textContent = '「' + it.title + '」（' + it.url + '）是飞牛桌面上已有的 Docker 容器快捷方式，移除后重新打开一次飞牛桌面，图标就不见了；容器本身和它的数据都不受影响。确定移除？';
  } else {
    $('del-text').textContent = '「' + it.title + '」（' + it.url + '）会从飞牛桌面上移除 —— 重新打开一次飞牛桌面，图标就不见了；容器本身和它的数据都不受影响。确定移除？';
  }
  openModal('modal-del');
}

function confirmDelete() {
  const it = deleting;
  if (!it) return;
  const btn = $('btn-del-confirm');
  const oldText = btn.textContent;
  btn.disabled = true;
  btn.textContent = '正在移除…';
  request('DELETE', 'api/desktop?service=' + encodeURIComponent(it.service) + '&app=' + encodeURIComponent(it.app || '')).then(function () {
    desktopState.items = desktopState.items.filter(function (x) { return x.service !== it.service; });
    closeModal('modal-del');
    deleting = null;
    renderList();
    toast('已移除「' + it.title + '」，重开飞牛桌面后图标消失');
  }, function (err) {
    toast('移除失败：' + err.message);
  }).then(function () {
    btn.disabled = false;
    btn.textContent = oldText;
  });
}

export function initDeleteModal() {
  $('btn-del-confirm').addEventListener('click', confirmDelete);
}
