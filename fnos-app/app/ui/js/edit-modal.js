// 编辑弹窗：编辑名称/地址/打开方式/可见性，以及更换或恢复图标。

import { $, firstChar, tintOf } from './dom.js';
import { request } from './api.js';
import { toast, openModal, closeModal } from './ui.js';
import { readIconFile } from './icon-file.js';
import { findItem, replaceItem, renderList } from './desktop-list.js';

let editing = null;
let editIconData = '';
let editIconReset = false;

export function openEdit(service) {
  const it = findItem(service);
  if (!it) return;
  editing = it;
  $('edit-title').value = it.title || '';
  $('edit-url').value = it.url || '';
  const val = it.openType === 'iframe' ? 'iframe' : 'url';
  const radios = document.querySelectorAll('input[name="edit-open"]');
  for (let i = 0; i < radios.length; i++) radios[i].checked = (radios[i].value === val);
  $('edit-all').checked = !!it.allUsers;

  editIconData = '';
  editIconReset = false;
  $('edit-icon-file').value = '';
  renderEditIcon();
  updateEditIconHint();
  updateEditPreview();
  openModal('modal-edit');
}

function editIconSrc() {
  const it = editing;
  if (!it) return '';
  if (editIconData) return editIconData;
  if (editIconReset) {
    return 'api/icon?service=' + encodeURIComponent(it.service) +
      '&app=' + encodeURIComponent(it.app || '') +
      '&preview=1&t=' + Date.now();
  }
  return it.iconUrl || '';
}

function renderEditIcon() {
  const it = editing;
  const btn = $('edit-icon-btn');
  const img = $('edit-icon-img');
  const fb = $('edit-icon-fallback');
  if (!it || !btn || !img || !fb) return;
  const src = editIconSrc();
  fb.textContent = firstChar($('edit-title').value || it.title);
  fb.style.background = tintOf(it.service || it.title);
  btn.classList.toggle('has-icon', !!src);
  if (!src) {
    img.hidden = true;
    img.removeAttribute('src');
    fb.hidden = false;
    return;
  }
  img.hidden = true;
  fb.hidden = false;
  img.onload = function () {
    if (img.getAttribute('src') !== src) return;
    img.hidden = false;
    fb.hidden = true;
  };
  img.onerror = function () {
    if (img.getAttribute('src') !== src) return;
    img.hidden = true;
    fb.hidden = false;
  };
  img.setAttribute('src', src);
}

function updateEditIconHint() {
  const it = editing;
  const st = $('edit-icon-state');
  const clr = $('edit-icon-clear');
  if (!it || !st || !clr) return;
  if (editIconData) {
    st.textContent = '已选择新图标，保存后生效';
    clr.hidden = false;
    clr.textContent = '取消更换';
  } else if (editIconReset) {
    st.textContent = '保存后将恢复默认图标';
    clr.hidden = false;
    clr.textContent = '保留原图标';
  } else if (it.hasCustomIcon) {
    st.textContent = '当前为自定义图标';
    clr.hidden = !it.canResetIcon;
    clr.textContent = '恢复默认图标';
  } else {
    st.textContent = '点击左侧图标可更换图标';
    clr.hidden = true;
    clr.textContent = '恢复默认图标';
  }
}

function onEditIconFilePicked(e) {
  const input = e.target;
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  readIconFile(file).then(function (dataUrl) {
    editIconData = dataUrl;
    editIconReset = false;
    renderEditIcon();
    updateEditIconHint();
    toast('已选择新图标，保存后生效');
  }, function (err) {
    toast('图标读取失败：' + (err && err.message ? err.message : '请换一张图片'));
  });
}

function onEditIconClear() {
  const it = editing;
  if (!it) return;
  if (editIconData) {
    editIconData = '';
    $('edit-icon-file').value = '';
    renderEditIcon();
    updateEditIconHint();
    return;
  }
  if (editIconReset) {
    editIconReset = false;
    renderEditIcon();
    updateEditIconHint();
    return;
  }
  if (it.hasCustomIcon && it.canResetIcon) {
    editIconReset = true;
    editIconData = '';
    renderEditIcon();
    updateEditIconHint();
  }
}

function updateEditPreview() {
  const v = $('edit-url').value.trim();
  $('edit-preview').textContent = v || '（请填写地址）';
}

export function saveEdit() {
  const it = editing;
  if (!it) return;
  const title = $('edit-title').value.trim();
  const url = $('edit-url').value.trim();
  if (!title) { toast('请填写名称（最多 200 字）'); $('edit-title').focus(); return; }
  if (title.length > 200) { toast('名称最多 200 字'); return; }
  if (!url) { toast('请填写地址'); $('edit-url').focus(); return; }
  if (!/^https?:\/\//i.test(url)) { toast('地址需以 http:// 或 https:// 开头'); $('edit-url').focus(); return; }
  const openType = (document.querySelector('input[name="edit-open"]:checked') || {}).value || 'url';
  const allUsers = $('edit-all').checked;
  const payload = { service: it.service, app: it.app || '', title: title, url: url, openType: openType, allUsers: allUsers };
  if (editIconData) payload.iconData = editIconData;
  else if (editIconReset) payload.iconReset = true;
  const btn = $('btn-edit-submit');
  const oldText = btn.textContent;
  btn.disabled = true;
  btn.textContent = '保存中…';
  request('PUT', 'api/desktop', payload).then(function (d) {
    replaceItem(d.item);
    closeModal('modal-edit');
    editing = null;
    editIconData = '';
    editIconReset = false;
    renderList();
    toast('已保存，重开飞牛桌面后生效');
  }, function (err) {
    toast('保存失败：' + err.message);
  }).then(function () {
    btn.disabled = false;
    btn.textContent = oldText;
  });
}

export function initEditModal() {
  $('btn-edit-submit').addEventListener('click', saveEdit);
  $('edit-icon-btn').addEventListener('click', function () { $('edit-icon-file').click(); });
  $('edit-icon-file').addEventListener('change', onEditIconFilePicked);
  $('edit-icon-clear').addEventListener('click', onEditIconClear);
  $('edit-url').addEventListener('input', updateEditPreview);
  $('edit-url').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); saveEdit(); }
  });
}
