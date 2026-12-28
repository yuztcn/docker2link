// 轻提示与弹窗栈。

import { $ } from './dom.js';

let modalStack = [];
let toastTimer = null;

export function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.hidden = true; }, 2800);
}

export function openModal(id) {
  const el = $(id);
  if (!el) return;
  el.hidden = false;
  if (modalStack.indexOf(id) < 0) modalStack.push(id);
  document.body.style.overflow = 'hidden';
}

export function closeModal(id) {
  const el = $(id);
  if (!el) return;
  el.hidden = true;
  const i = modalStack.indexOf(id);
  if (i >= 0) modalStack.splice(i, 1);
  if (!modalStack.length) document.body.style.overflow = '';
}

// 关闭最上层弹窗；没有打开任何弹窗时返回 false。
export function closeTopModal() {
  if (!modalStack.length) return false;
  closeModal(modalStack[modalStack.length - 1]);
  return true;
}
