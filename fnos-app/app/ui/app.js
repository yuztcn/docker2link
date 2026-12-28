// docker2link 前端入口：绑定全局事件并初始化页面。

import { $ } from './js/dom.js';
import { closeModal, closeTopModal } from './js/ui.js';
import { loadDesktop, toggleShortcut, copyShortcutUrl } from './js/desktop-list.js';
import { openAdd, initAddModal } from './js/add-modal.js';
import { openEdit, initEditModal } from './js/edit-modal.js';
import { openDelete, initDeleteModal } from './js/delete-modal.js';
import { initAboutModal } from './js/about-modal.js';
import { initWindowTitle } from './js/window-title.js';

// ---------------------------------------------------------------------
// 事件绑定与初始化
// ---------------------------------------------------------------------

function bindEvents() {
  $('btn-add').addEventListener('click', openAdd);

  $('card-grid').addEventListener('click', function (e) {
    const el = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!el) return;
    const service = el.getAttribute('data-service');
    const act = el.getAttribute('data-act');
    if (!service) return;
    if (act === 'edit') openEdit(service);
    else if (act === 'delete') openDelete(service);
    else if (act === 'toggle') toggleShortcut(service, el);
    else if (act === 'copy') copyShortcutUrl(service);
  });

  const masks = document.querySelectorAll('.modal-mask');
  for (let m = 0; m < masks.length; m++) {
    (function (mask) {
      mask.addEventListener('click', function (e) {
        if (e.target === mask) closeModal(mask.id);
      });
    })(masks[m]);
  }

  document.addEventListener('click', function (e) {
    const c = e.target.closest ? e.target.closest('[data-close]') : null;
    if (!c) return;
    const mask = c.closest('.modal-mask');
    if (mask) closeModal(mask.id);
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' || e.key === 'Esc') {
      if (closeTopModal()) e.preventDefault();
    }
  });
}

function init() {
  initWindowTitle();
  initAddModal();
  initEditModal();
  initDeleteModal();
  initAboutModal();
  bindEvents();
  $('loading-state').hidden = false;
  loadDesktop();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
