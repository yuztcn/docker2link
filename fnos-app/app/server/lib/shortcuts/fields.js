'use strict';

// 快捷方式领域常量与字段解析/格式化。

const { APP_NAME } = require('../config');
const icons = require('../icons');

const SERVICE_SOURCE = 'trim.app-center';
const SERVICE_PREFIX_DOCKER = APP_NAME + '.docker.';
const SERVICE_PREFIX_CUSTOM = APP_NAME + '.custom.';

function clampTitle(raw) {
    let s = String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (s.length > 200) s = s.slice(0, 200).trim();
    return s;
}

function decodeTitle(raw) {
    if (raw == null) return '';
    const s = String(raw);
    try {
        const v = JSON.parse(s);
        if (typeof v === 'string') return v;
    } catch (_e) { /* not json */ }
    if (s.length >= 2 && s[0] === '"' && s[s.length - 1] === '"') {
        return s.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
    return s;
}

function normalizePath(p) {
    let s = String(p == null ? '' : p).trim();
    if (!s) return '/';
    if (s[0] !== '/') s = '/' + s;
    return s;
}

function parseEntryUrl(raw) {
    let obj = {};
    try {
        const v = JSON.parse(raw || '{}');
        if (v && typeof v === 'object') obj = v;
    } catch (_e) { /* ignore */ }
    return {
        protocol: String(obj.protocol || 'http').replace(/:$/, ''),
        port: obj.port == null ? '' : String(obj.port),
        path: normalizePath(obj.path || '/'),
        host: obj.host ? String(obj.host) : '',
    };
}

function sanitizeSlug(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'link';
}

function extractIconSlug(iconPath) {
    const m = String(iconPath || '').match(/\/images\/dk-(.+)_\{0\}\.png$/);
    return m ? icons.safeSlug(m[1]) : '';
}

function isOwnApp(appName) {
    return !appName || appName === APP_NAME;
}

function isDockerPrefixed(service) {
    return String(service || '').indexOf(SERVICE_PREFIX_DOCKER) === 0;
}

// 由 service 前缀判断本应用快捷方式类型（docker / custom）。
function kindFromService(service) {
    return isDockerPrefixed(service) ? 'docker' : 'custom';
}

// 列表展示用：外部应用的 .docker. 快捷方式同样视为 Docker 类型。
function isDockerLikeService(service) {
    const s = String(service || '');
    return s.indexOf('.docker.') >= 0 || s.indexOf(SERVICE_PREFIX_DOCKER) === 0;
}

// 从 service_name 里解析 docker 容器名与端口：<app>.docker.<容器名>-p<端口>
function parseDockerService(service) {
    const s = String(service || '');
    const idx = s.lastIndexOf('.docker.');
    if (idx < 0) return null;
    const m = s.slice(idx + '.docker.'.length).match(/^(.*)-p(\d+)$/);
    if (!m) return null;
    return { container: m[1], port: m[2] };
}

module.exports = {
    SERVICE_SOURCE,
    SERVICE_PREFIX_DOCKER,
    SERVICE_PREFIX_CUSTOM,
    clampTitle,
    decodeTitle,
    normalizePath,
    parseEntryUrl,
    sanitizeSlug,
    extractIconSlug,
    isOwnApp,
    kindFromService,
    isDockerLikeService,
    parseDockerService,
};
