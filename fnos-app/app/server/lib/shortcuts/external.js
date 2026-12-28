'use strict';

// 外部应用（如牛管家 cowbutler）创建的 Docker 快捷方式兼容处理。

const fs = require('fs');
const path = require('path');
const { APP_NAME } = require('../config');
const { parseDockerService } = require('./fields');
const meta = require('./meta');

const APPCENTER_BASE = ['/usr/local/apps/@appcenter', '/var/apps'];

// 读取其它应用（例如牛管家 cowbutler）生成的静态图标文件。
function readExternalIcon(row, size) {
    const iconPath = String((row && row.icon) || '');
    const m = iconPath.match(/\/serviceicon\/([A-Za-z0-9._-]+)\/ui\/images\/([A-Za-z0-9._-]*\{0\}[A-Za-z0-9._-]*)$/);
    if (!m) return null;
    const appDir = m[1];
    const wanted = [size === 256 ? 256 : 64, size === 256 ? 64 : 256];
    for (const sz of wanted) {
        const file = m[2].replace('{0}', String(sz));
        const candidates = APPCENTER_BASE.map((base) => path.join(base, appDir, 'ui', 'images', file))
            .concat(APPCENTER_BASE.map((base) => path.join(base, appDir, 'target', 'ui', 'images', file)));
        for (const p of candidates) {
            try {
                if (fs.existsSync(p)) return fs.readFileSync(p);
            } catch (_e) { /* ignore */ }
        }
    }
    return null;
}

// 外部快捷方式被本应用更换图标前记录的原图标；旧数据未记录时按外部应用图标命名习惯推断。
function resolveExternalOriginalIcon(row) {
    if (!row) return '';
    const m = meta.getEntry(row.service);
    if (m && m.originalIcon) return String(m.originalIcon);
    const dc = parseDockerService(row.service);
    if (dc && row.appName) {
        const cand = '/app-center-static/serviceicon/' + row.appName + '/ui/images/dk-' + dc.container + '_{0}.png';
        if (readExternalIcon({ icon: cand }, 64)) return cand;
    }
    return '';
}

// 判断图标路径是否指向本应用的静态图标目录。
function isOurIconPath(iconPath) {
    return String(iconPath || '').indexOf('/serviceicon/' + APP_NAME + '/') >= 0;
}

module.exports = {
    APPCENTER_BASE,
    readExternalIcon,
    resolveExternalOriginalIcon,
    isOurIconPath,
};
