// 关于弹窗：展示应用信息与打赏二维码。

import { $ } from './dom.js';
import { openModal } from './ui.js';

export function initAboutModal() {
  $('btn-about').addEventListener('click', function () {
    openModal('modal-about');
  });
}
