// 窗口标题栏显示版本号：
// 1) 直接打开页面时，浏览器标签标题显示 “Docker快捷方式 vX.Y.Z”；
// 2) 在飞牛桌面窗口（iframe）中打开时，飞牛桌面窗口标题栏由宿主根据入口标题渲染，
//    这里在所属窗口的标题栏标题后追加版本号（仅作用于当前应用窗口，不改桌面图标名称）。

const APP_NAME = 'Docker快捷方式';

function readVersion() {
  const meta = document.querySelector('meta[name="app-version"]');
  return meta ? String(meta.getAttribute('content') || '').trim() : '';
}

function patchHostWindowTitle(version) {
  let frame = null;
  try {
    frame = window.frameElement;
  } catch (e) {
    frame = null;
  }
  if (!frame || !frame.closest) return;

  const hostWin = frame.closest('.trim-ui__app-layout--window');
  if (!hostWin) return;

  let doc;
  try {
    doc = frame.ownerDocument;
  } catch (e) {
    return;
  }
  if (!doc) return;

  const label = 'v' + version;

  function apply() {
    const header = hostWin.querySelector('.trim-ui__app-layout--header-title');
    if (!header) return;
    let badge = header.querySelector('[data-d2l-window-version]');
    if (badge) {
      if (badge.textContent !== label) badge.textContent = label;
      badge.setAttribute('data-d2l-window-version', label);
      return;
    }
    badge = doc.createElement('span');
    badge.setAttribute('data-d2l-window-version', label);
    badge.textContent = label;
    badge.style.cssText = 'margin-left:6px;font-size:12px;font-weight:400;line-height:20px;color:var(--semi-color-text-2,#8a8f99);white-space:nowrap;flex:none;';
    const titleSpan = header.querySelector('span:not([data-d2l-window-version])');
    if (titleSpan && titleSpan.parentNode) {
      titleSpan.parentNode.insertBefore(badge, titleSpan.nextSibling);
    } else {
      header.appendChild(badge);
    }
  }

  apply();

  // 宿主 React 重新渲染时可能会移除追加的节点，监听后自动补回。
  const observer = new MutationObserver(function () {
    apply();
  });
  observer.observe(hostWin, { childList: true, subtree: true });
  window.addEventListener('pagehide', function () {
    observer.disconnect();
  });
}

export function initWindowTitle() {
  const version = readVersion();
  if (version) document.title = APP_NAME + ' v' + version;
  if (!version) return;
  try {
    patchHostWindowTitle(version);
  } catch (e) {
    // 宿主结构变化时静默忽略，不影响页面其它功能
  }
}
