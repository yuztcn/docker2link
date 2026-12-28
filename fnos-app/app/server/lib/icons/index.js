'use strict';

// 快捷方式图标管理（统一出口）：
//   - 优先从容器 Web 页面提取站点图标（HTML 图标引用 / data: 内嵌图 / manifest / favicon.ico）
//   - 抓不到时用 png.js 生成字母/网格图标
//   - 图标同时写入数据目录（供本应用 /api/icon 使用）与 ui/images
//     （供飞牛桌面通过 /app-center-static/serviceicon/docker2link/ui/images/dk-xxx_{0}.png 使用）

const codec = require('./codec');
const favicon = require('./favicon');
const files = require('./files');

module.exports = {
    ICON_DIR: files.ICON_DIR,
    UI_ICON_DIR: files.UI_ICON_DIR,
    safeSlug: files.safeSlug,
    ensureIcon: files.ensureIcon,
    ensureLocalIcon: files.ensureLocalIcon,
    previewIcon: files.previewIcon,
    writeCustomIcon: files.writeCustomIcon,
    parseCustomIconDataUrl: files.parseCustomIconDataUrl,
    syncUiIcons: files.syncUiIcons,
    getIconFile: files.getIconFile,
    removeIcon: files.removeIcon,
    iconExists: files.iconExists,
    fileNames: files.fileNames,
    // 供本地测试使用
    _decodeAnyImage: codec.decodeAnyImage,
    _decodeDataUrl: codec.decodeDataUrl,
    _decodeGif: codec.decodeGif,
    _parseIconHints: favicon.parseIconHints,
};
