'use strict';

// 图标文件读写：数据目录 icons/ 为主，同时同步到界面静态目录 ui/images/。

const fs = require('fs');
const path = require('path');
const { DATA_DIR, UI_DIR } = require('../config');
const { makeTile } = require('../png');
const logger = require('../logger');
const { fetchFaviconFromAny } = require('./favicon');

const ICON_DIR = path.join(DATA_DIR, 'icons');
const UI_ICON_DIR = path.join(UI_DIR, 'images');

fs.mkdirSync(ICON_DIR, { recursive: true });
try { fs.mkdirSync(UI_ICON_DIR, { recursive: true }); } catch (_e) { /* ignore */ }

function safeSlug(slug) {
    return String(slug || 'app').replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '_').slice(0, 80) || 'app';
}

function fileNames(slug) {
    const s = safeSlug(slug);
    return { f64: 'dk-' + s + '_64.png', f256: 'dk-' + s + '_256.png' };
}

function writeIconFiles(slug, png64, png256) {
    const names = fileNames(slug);
    fs.mkdirSync(ICON_DIR, { recursive: true });
    fs.writeFileSync(path.join(ICON_DIR, names.f64), png64);
    fs.writeFileSync(path.join(ICON_DIR, names.f256), png256);
    try {
        fs.mkdirSync(UI_ICON_DIR, { recursive: true });
        fs.writeFileSync(path.join(UI_ICON_DIR, names.f64), png64);
        fs.writeFileSync(path.join(UI_ICON_DIR, names.f256), png256);
    } catch (err) {
        logger.info('[icons] cannot mirror icon to ui/images: ' + (err.message || err));
    }
}

// 前端上传的自定义图标：canvas 已统一转为 256x256 PNG 的 data URL。
function parseCustomIconDataUrl(dataUrl) {
    const s = String(dataUrl == null ? '' : dataUrl);
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=\r\n]+)$/.exec(s);
    if (!m) return null;
    let buf;
    try {
        buf = Buffer.from(m[1], 'base64');
    } catch (_e) {
        return null;
    }
    if (!buf || buf.length < 24 || buf.length > 768 * 1024) return null;
    if (buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return null;
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    if (w < 8 || h < 8 || w > 1024 || h > 1024) return null;
    return buf;
}

// 自定义图标：直接写入 64 / 256 两个文件（同图，浏览器按显示尺寸缩放）。
function writeCustomIcon(slug, dataUrl) {
    const buf = parseCustomIconDataUrl(dataUrl);
    if (!buf) return false;
    writeIconFiles(slug, buf, buf);
    return true;
}

// 仅用于界面预览，不写入磁盘：优先抓站点图标，抓不到返回生成的字母/网格图。
async function previewIcon(slug, title, originUrl) {
    const favicon = await fetchFaviconFromAny(originUrl, 1500);
    if (favicon) return { buf: favicon, source: 'favicon' };
    const tile = makeTile(slug, title);
    return { buf: tile.png256, source: 'generated' };
}

// ensureIcon 为快捷方式准备图标，返回图标来源（favicon / generated）。
async function ensureIcon(slug, title, originUrl) {
    const favicon = await fetchFaviconFromAny(originUrl, 1800);
    if (favicon) {
        writeIconFiles(slug, favicon, favicon);
        return 'favicon';
    }
    const tile = makeTile(slug, title);
    writeIconFiles(slug, tile.png64, tile.png256);
    return 'generated';
}

// 本地兜底：图标文件已存在则直接复用；否则本地生成默认图（不访问网络）。
// 供“自愈重建丢失快捷方式”场景使用——重建时不应再发起网络抓取。
function ensureLocalIcon(slug, title) {
    if (iconExists(slug)) return 'existing';
    const tile = makeTile(slug, title);
    writeIconFiles(slug, tile.png64, tile.png256);
    return 'generated';
}

// 把数据目录中的图标同步到 ui/images（升级后恢复静态图标文件）。
function syncUiIcons() {
    let names = [];
    try {
        names = fs.readdirSync(ICON_DIR).filter((n) => /^dk-.*\.png$/.test(n));
    } catch (_e) {
        return;
    }
    try { fs.mkdirSync(UI_ICON_DIR, { recursive: true }); } catch (_e) { /* ignore */ }
    for (const name of names) {
        try {
            const src = path.join(ICON_DIR, name);
            const dst = path.join(UI_ICON_DIR, name);
            let same = false;
            try {
                const a = fs.statSync(src);
                const b = fs.statSync(dst);
                same = a.size === b.size && a.mtimeMs <= b.mtimeMs;
            } catch (_e) {
                same = false;
            }
            if (!same) fs.copyFileSync(src, dst);
        } catch (err) {
            logger.info('[icons] sync ' + name + ' failed: ' + (err.message || err));
        }
    }
}

function getIconFile(slug, size) {
    const names = fileNames(slug);
    const file = size === 256 ? names.f256 : names.f64;
    for (const dir of [ICON_DIR, UI_ICON_DIR]) {
        try {
            const p = path.join(dir, file);
            if (fs.existsSync(p)) return fs.readFileSync(p);
        } catch (_e) { /* ignore */ }
    }
    return null;
}

function removeIcon(slug) {
    const names = fileNames(slug);
    for (const dir of [ICON_DIR, UI_ICON_DIR]) {
        for (const name of [names.f64, names.f256]) {
            try { fs.unlinkSync(path.join(dir, name)); } catch (_e) { /* ignore */ }
        }
    }
}

function iconExists(slug) {
    try {
        return fs.existsSync(path.join(ICON_DIR, fileNames(slug).f64));
    } catch (_e) {
        return false;
    }
}

module.exports = {
    ICON_DIR,
    UI_ICON_DIR,
    safeSlug,
    fileNames,
    writeIconFiles,
    parseCustomIconDataUrl,
    writeCustomIcon,
    previewIcon,
    ensureIcon,
    ensureLocalIcon,
    syncUiIcons,
    getIconFile,
    removeIcon,
    iconExists,
};
