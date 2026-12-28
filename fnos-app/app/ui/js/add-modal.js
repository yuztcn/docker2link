// 添加弹窗：从 Docker 容器或自定义地址添加快捷方式，支持端口切换与图标预览/上传。

import { $, esc, tintOf, firstChar } from './dom.js';
import { request } from './api.js';
import { toast, openModal, closeModal } from './ui.js';
import { readIconFile } from './icon-file.js';
import { loadDesktop } from './desktop-list.js';

let addTab = 'docker';
let containers = [];
let containersLoaded = false;
let containersError = '';
let selectedContainer = null;
let selectedPort = null;
let urlTouched = false;
let titleAutoValue = '';
let addIconData = '';
let containerIconUrl = '';
let containerIconSource = '';
let busy = false;

function setUrlHint(msg, bad) {
  const el = $('add-url-hint');
  el.hidden = !msg;
  el.textContent = msg || '';
  el.className = 'field-tip' + (bad ? ' bad' : '');
}

function addIconDesiredSrc() {
  if (addIconData) return addIconData;
  return containerIconUrl || '';
}

function buildContainerIconUrl() {
  const c = selectedContainer;
  if (!c || !c.name) return '';
  return 'api/container-icon?container=' + encodeURIComponent(c.name) +
    '&port=' + encodeURIComponent(selectedPort || '') +
    '&t=' + Date.now();
}

// 查询预览图标是真实提取的站点图标还是默认生成图，用于准确提示。
function probeContainerIconSource() {
  const c = selectedContainer;
  if (!c || !containerIconUrl || addIconData) return;
  const port = selectedPort;
  const url = containerIconUrl.replace(/&t=\d+$/, '') + '&meta=1';
  fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store' }).then(function (r) {
    return r.ok ? r.json() : null;
  }).then(function (d) {
    if (!d || !d.ok) return;
    if (selectedContainer !== c || selectedPort !== port || addTab !== 'docker') return;
    containerIconSource = d.source === 'favicon' ? 'favicon' : 'generated';
    updateIconHint();
  }, function () { /* ignore */ });
}

function renderAddIcon() {
  const btn = $('add-icon-btn');
  const img = $('add-icon-img');
  const fb = $('add-icon-fallback');
  const src = addIconDesiredSrc();
  btn.classList.toggle('has-icon', !!src);
  if (!src) {
    img.hidden = true;
    img.removeAttribute('src');
    fb.hidden = false;
    return;
  }
  if (img.getAttribute('src') !== src) {
    img.hidden = true;
    fb.hidden = false;
    img.setAttribute('src', src);
  }
}

function updateIconHint() {
  const st = $('add-icon-state');
  $('add-icon-clear').hidden = !addIconData;
  if (addIconData) {
    st.textContent = '已使用自定义图标';
  } else if (addTab === 'docker' && selectedContainer) {
    if (containerIconSource === 'favicon') {
      st.textContent = '已自动提取容器图标，点击左侧可自定义';
    } else if (containerIconSource === 'generated') {
      st.textContent = '未提取到容器图标，已使用默认图标，点击左侧可自定义';
    } else {
      st.textContent = '正在提取容器图标…';
    }
  } else {
    st.textContent = '点击左侧图标可自定义图标';
  }
}

function onIconFilePicked(e) {
  const input = e.target;
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  readIconFile(file).then(function (dataUrl) {
    addIconData = dataUrl;
    renderAddIcon();
    updateIconHint();
    toast('已设置自定义图标');
  }, function (err) {
    toast('图标读取失败：' + (err && err.message ? err.message : '请换一张图片'));
  });
}

function clearCustomIcon() {
  if (!addIconData) return;
  addIconData = '';
  $('add-icon-file').value = '';
  containerIconSource = '';
  renderAddIcon();
  updateIconHint();
  if (addTab === 'docker' && selectedContainer && containerIconUrl) {
    probeContainerIconSource();
  }
}

function setAddTab(tab) {
  addTab = tab === 'custom' ? 'custom' : 'docker';
  const tabs = document.querySelectorAll('.tab');
  for (let i = 0; i < tabs.length; i++) tabs[i].classList.toggle('active', tabs[i].getAttribute('data-tab') === addTab);
  $('tab-docker').hidden = addTab !== 'docker';
  $('tab-custom').hidden = addTab !== 'custom';
  $('add-name-hint').textContent = addTab === 'docker' ? '选择容器后自动填入，可修改' : '必填，最多 200 字';
  $('add-title').placeholder = addTab === 'docker' ? '图标名称' : '比如 Jellyfin 影音';
  if (addTab === 'custom') {
    const titleInput = $('add-title');
    if (titleAutoValue && titleInput.value.trim() === titleAutoValue) titleInput.value = '';
    titleAutoValue = '';
    selectedContainer = null;
    selectedPort = null;
    containerIconUrl = '';
    containerIconSource = '';
    renderPortChips();
    setUrlHint('');
  } else {
    renderContainerList();
    renderPortChips();
    applyContainerUrl();
  }
  renderAddIcon();
  updateIconHint();
}

function loadContainers() {
  containersError = '';
  containersLoaded = false;
  if (addTab === 'docker') {
    $('container-list').innerHTML = '<div class="clist-state">正在读取 Docker 容器…</div>';
  }
  request('GET', 'api/containers').then(function (d) {
    containers = d.containers || [];
    containersLoaded = true;
    containersError = d.dockerError ? ('读取 Docker 容器失败：' + d.dockerError) : '';
    renderContainerList();
  }, function (err) {
    containers = [];
    containersLoaded = false;
    containersError = '读取 Docker 容器失败：' + err.message;
    renderContainerList();
  });
}

function renderContainerList() {
  if (addTab !== 'docker') return;
  const box = $('container-list');
  if (!box) return;
  if (containersError) {
    box.innerHTML = '<div class="clist-state bad">' + esc(containersError) + '</div>';
    return;
  }
  if (!containersLoaded && !containers.length) {
    box.innerHTML = '<div class="clist-state">正在读取 Docker 容器…</div>';
    return;
  }
  const q = ($('container-search').value || '').trim().toLowerCase();
  const list = containers.filter(function (c) {
    if (!q) return true;
    return String(c.name || '').toLowerCase().indexOf(q) >= 0 || String(c.image || '').toLowerCase().indexOf(q) >= 0;
  });
  if (!list.length) {
    box.innerHTML = '<div class="clist-state">' + (containers.length ? '没有匹配的容器' : '没有找到 Docker 容器') + '</div>';
    return;
  }
  box.innerHTML = list.map(function (c) {
    const on = selectedContainer && selectedContainer.name === c.name;
    return '' +
      '<button type="button" class="crow' + (on ? ' on' : '') + '" data-cname="' + esc(c.name) + '" role="option" aria-selected="' + (on ? 'true' : 'false') + '">' +
        '<span class="crow-ico" style="background:' + tintOf(c.name) + '">' + esc(firstChar(c.name)) + '</span>' +
        '<span class="crow-txt">' +
          '<span class="crow-name-row">' +
            '<span class="crow-n">' + esc(c.name) + '</span>' +
            '<span class="crow-dot' + (c.running ? ' run' : '') + '" title="' + (c.running ? '运行中' : esc(c.state || '已停止')) + '"></span>' +
          '</span>' +
          '<span class="crow-i">' + esc(c.image || '') + '</span>' +
        '</span>' +
      '</button>';
  }).join('');
}

function renderPortChips() {
  const box = $('port-chips');
  const c = selectedContainer;
  if (addTab !== 'docker' || !c || !c.ports || !c.ports.length) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  box.hidden = false;
  let html = '<span class="port-chips-label">映射端口</span>';
  for (let i = 0; i < c.ports.length; i++) {
    const p = c.ports[i];
    const on = p.hostPort === selectedPort;
    html += '<button type="button" class="chip' + (on ? ' on' : '') + '" data-port="' + p.hostPort + '" title="宿主机端口 ' + p.hostPort + ' → 容器端口 ' + (p.containerPort || '?') + '">' +
      p.hostPort + '<em>→ ' + (p.containerPort || '?') + (p.localOnly ? ' · 仅本机' : '') + '</em></button>';
  }
  box.innerHTML = html;
}

function applyContainerUrl() {
  const c = selectedContainer;
  if (!c) {
    if (!urlTouched) $('add-url').value = '';
    setUrlHint('');
    return;
  }
  if (!selectedPort) {
    $('add-url').value = '';
    setUrlHint('该容器没有可用的 TCP 端口映射，请手动填写地址', true);
    return;
  }
  const host = location.hostname || '127.0.0.1';
  $('add-url').value = 'http://' + host + ':' + selectedPort + '/';
  let anyLocal = false;
  for (let i = 0; i < c.ports.length; i++) {
    if (c.ports[i].hostPort === selectedPort && c.ports[i].localOnly) anyLocal = true;
  }
  if (anyLocal) setUrlHint('提示：该端口仅绑定在 127.0.0.1，局域网内可能无法直接访问', false);
  else setUrlHint('');
}

function autoFillTitle(containerName) {
  const input = $('add-title');
  const cur = input.value.trim();
  if (!cur || cur === titleAutoValue) {
    input.value = containerName;
    titleAutoValue = containerName;
  }
}

function selectContainer(name) {
  let found = null;
  for (let i = 0; i < containers.length; i++) {
    if (containers[i].name === name) { found = containers[i]; break; }
  }
  if (!found) return;
  selectedContainer = found;
  selectedPort = (found.ports && found.ports.length) ? found.ports[0].hostPort : null;
  urlTouched = false;
  containerIconSource = '';
  autoFillTitle(found.name);
  containerIconUrl = buildContainerIconUrl();
  renderContainerList();
  renderPortChips();
  applyContainerUrl();
  renderAddIcon();
  updateIconHint();
}

function choosePort(port) {
  const n = parseInt(port, 10);
  if (!Number.isFinite(n)) return;
  selectedPort = n;
  urlTouched = false;
  containerIconSource = '';
  containerIconUrl = buildContainerIconUrl();
  renderPortChips();
  applyContainerUrl();
  renderAddIcon();
  updateIconHint();
}

function resetAddForm() {
  addTab = 'docker';
  selectedContainer = null;
  selectedPort = null;
  urlTouched = false;
  titleAutoValue = '';
  addIconData = '';
  containerIconUrl = '';
  containerIconSource = '';
  containersError = '';
  $('add-title').value = '';
  $('add-url').value = '';
  $('container-search').value = '';
  $('add-all').checked = true;
  $('add-icon-file').value = '';
  const r = document.querySelector('input[name="add-open"][value="url"]');
  if (r) r.checked = true;
  setUrlHint('');
  setAddTab('docker');
}

export function openAdd() {
  resetAddForm();
  openModal('modal-add');
  loadContainers();
  setTimeout(function () {
    try { $('add-title').focus(); } catch (e) { /* ignore */ }
  }, 60);
}

export function submitAdd() {
  if (busy) return;
  const tab = addTab;
  const title = $('add-title').value.trim();
  const url = $('add-url').value.trim();
  const openType = (document.querySelector('input[name="add-open"]:checked') || {}).value || 'url';
  const allUsers = $('add-all').checked;
  let payload;
  if (tab === 'docker') {
    if (!selectedContainer) { toast('请先选择要添加的容器'); return; }
    if (!url) { toast('请填写地址'); $('add-url').focus(); return; }
    if (!/^https?:\/\//i.test(url)) { toast('地址需以 http:// 或 https:// 开头'); $('add-url').focus(); return; }
    payload = { mode: 'docker', title: title, container: selectedContainer.name, url: url, openType: openType, allUsers: allUsers };
  } else {
    if (!title) { toast('请填写名称（最多 200 字）'); $('add-title').focus(); return; }
    if (title.length > 200) { toast('名称最多 200 字'); return; }
    if (!url) { toast('请填写地址'); $('add-url').focus(); return; }
    if (!/^https?:\/\//i.test(url)) { toast('地址需以 http:// 或 https:// 开头'); $('add-url').focus(); return; }
    payload = { mode: 'custom', title: title, url: url, openType: openType, allUsers: allUsers };
  }
  if (addIconData) payload.iconData = addIconData;
  const btn = $('btn-add-submit');
  const oldText = btn.textContent;
  btn.disabled = true;
  btn.textContent = '正在添加…';
  busy = true;
  request('POST', 'api/desktop', payload).then(function (d) {
    closeModal('modal-add');
    const name = (d.item && d.item.title) || title || (selectedContainer && selectedContainer.name) || '';
    toast((d.created ? '已添加「' : '已更新「') + name + '」，重开飞牛桌面后生效');
    return loadDesktop();
  }, function (err) {
    toast('添加失败：' + err.message);
  }).then(function () {
    btn.disabled = false;
    btn.textContent = oldText;
    busy = false;
  });
}

export function initAddModal() {
  $('btn-add-submit').addEventListener('click', submitAdd);
  $('add-icon-btn').addEventListener('click', function () { $('add-icon-file').click(); });
  $('add-icon-file').addEventListener('change', onIconFilePicked);
  $('add-icon-clear').addEventListener('click', clearCustomIcon);
  $('add-icon-img').addEventListener('load', function () {
    const img = $('add-icon-img');
    if (img.getAttribute('src') === addIconDesiredSrc()) {
      img.hidden = false;
      $('add-icon-fallback').hidden = true;
      if (!addIconData && addTab === 'docker' && selectedContainer &&
          containerIconUrl && img.getAttribute('src') === containerIconUrl) {
        probeContainerIconSource();
      }
    }
  });
  $('add-icon-img').addEventListener('error', function () {
    const img = $('add-icon-img');
    if (img.getAttribute('src') === addIconDesiredSrc()) {
      img.hidden = true;
      $('add-icon-fallback').hidden = false;
      if (!addIconData && addTab === 'docker' && selectedContainer &&
          containerIconUrl && img.getAttribute('src') === containerIconUrl) {
        containerIconSource = 'generated';
        updateIconHint();
      }
    }
  });

  const tabs = document.querySelectorAll('.tab');
  for (let i = 0; i < tabs.length; i++) {
    (function (t) {
      t.addEventListener('click', function () { setAddTab(t.getAttribute('data-tab')); });
    })(tabs[i]);
  }

  $('container-search').addEventListener('input', renderContainerList);
  $('container-search').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      const first = $('container-list').querySelector('.crow');
      if (first) selectContainer(first.getAttribute('data-cname'));
    }
  });

  $('container-list').addEventListener('click', function (e) {
    const row = e.target.closest ? e.target.closest('.crow') : null;
    if (!row) return;
    selectContainer(row.getAttribute('data-cname'));
  });

  $('port-chips').addEventListener('click', function (e) {
    const chip = e.target.closest ? e.target.closest('.chip') : null;
    if (!chip) return;
    choosePort(chip.getAttribute('data-port'));
  });

  $('add-url').addEventListener('input', function () {
    urlTouched = true;
    setUrlHint('');
  });
  $('add-url').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); submitAdd(); }
  });
  $('add-title').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); submitAdd(); }
  });
}
