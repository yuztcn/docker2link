'use strict';

// 数据库行 -> 界面条目视图，以及可见范围（全部用户 / 仅当前用户）计算。

const { APP_NAME } = require('../config');
const icons = require('../icons');
const {
    SERVICE_PREFIX_DOCKER,
    decodeTitle,
    parseEntryUrl,
    sanitizeSlug,
    extractIconSlug,
    isOwnApp,
    kindFromService,
    isDockerLikeService,
    parseDockerService,
} = require('./fields');
const meta = require('./meta');
const { resolveExternalOriginalIcon, isOurIconPath } = require('./external');
const { buildDisplayUrl } = require('./url');

function inferAllUsers(ude, users) {
    const list = Array.isArray(ude) ? ude : [];
    const active = new Set(list.filter((u) => !u.deleted).map((u) => Number(u.uid)));
    const rowUids = new Set(list.map((u) => Number(u.uid)));
    if (active.size > 1 || rowUids.size > 1) return true;
    if (users && users.length > 1 && rowUids.size >= users.length) return true;
    return false;
}

function scopeUids(ctx, allUsers) {
    if (allUsers) {
        const set = new Set((ctx.users || []).map((n) => Number(n)));
        set.add(Number(ctx.uid));
        return Array.from(set).filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
    }
    return [Number(ctx.uid)];
}

function ensureMetaForRow(row, ctx) {
    const old = meta.getEntry(row.service);
    const parts = parseEntryUrl(row.url);
    if (!old) {
        const kind = kindFromService(row.service);
        let container = '';
        if (kind === 'docker') {
            const m = row.service.slice(SERVICE_PREFIX_DOCKER.length).match(/^(.*)-p(\d+)$/);
            if (m) container = m[1];
        }
        meta.setEntry(row.service, {
            service: row.service,
            kind,
            title: decodeTitle(row.title),
            container,
            image: '',
            host: parts.host,
            port: parts.port,
            path: parts.path,
            protocol: parts.protocol,
            openType: row.openType === 'iframe' ? 'iframe' : 'url',
            allUsers: inferAllUsers(row.ude, ctx.users),
            iconSlug: icons.safeSlug(extractIconSlug(row.icon) || sanitizeSlug(row.service.split('.').pop())),
            iconSource: 'existing',
            createdAt: '',
            updatedAt: '',
        });
        return true;
    }
    old.host = parts.host;
    old.port = parts.port;
    old.path = parts.path;
    old.protocol = parts.protocol;
    if (!old.iconSlug) {
        old.iconSlug = icons.safeSlug(extractIconSlug(row.icon) || sanitizeSlug(row.service.split('.').pop()));
        return true;
    }
    if (typeof old.allUsers !== 'boolean') {
        old.allUsers = inferAllUsers(row.ude, ctx.users);
        return true;
    }
    return false;
}

function rowToItem(row, ctx) {
    const own = isOwnApp(row.appName);
    const m = own ? (meta.getEntry(row.service) || {}) : {};
    const title = decodeTitle(row.title) || m.title || row.service;
    const parts = parseEntryUrl(row.url);
    const ude = Array.isArray(row.ude) ? row.ude : [];
    const onDesktop = ude.some((u) => Number(u.uid) === Number(ctx.uid) && !u.deleted);
    const allUsers = typeof m.allUsers === 'boolean' ? m.allUsers : inferAllUsers(ude, ctx.users);
    const openType = row.openType === 'iframe' ? 'iframe' : 'url';
    const isDockerService = isDockerLikeService(row.service);
    const kind = m.kind || (isDockerService ? 'docker' : 'custom');
    let container = m.container || '';
    if (!container && kind === 'docker') {
        const dc = parseDockerService(row.service);
        if (dc) container = dc.container;
    }
    const slug = (own ? m.iconSlug : '') || extractIconSlug(row.icon) || sanitizeSlug(row.service.split('.').pop());
    const extMeta = own ? null : (meta.getEntry(row.service) || null);
    const version = encodeURIComponent((own ? (m.updatedAt || m.createdAt) : (extMeta && extMeta.updatedAt)) || ('r' + (row.id || 1)));
    const ownIconSource = m.iconSource || 'existing';
    const externalOverridden = !own && isOurIconPath(row.icon);
    const iconSource = own ? ownIconSource : (externalOverridden ? 'custom' : 'original');
    const hasCustomIcon = iconSource === 'custom';
    const canResetIcon = own ? true : (hasCustomIcon ? !!resolveExternalOriginalIcon(row) : false);
    const appName = row.appName || APP_NAME;
    const iconQuery = 'api/icon?service=' + encodeURIComponent(row.service) +
        '&app=' + encodeURIComponent(appName) + '&v=' + version;
    return {
        service: row.service,
        app: appName,
        external: !own,
        title,
        url: buildDisplayUrl(parts, ctx.host),
        protocol: parts.protocol || 'http',
        port: parts.port || '',
        path: parts.path || '/',
        host: parts.host || '',
        openType,
        kind,
        container,
        image: m.image || '',
        allUsers,
        onDesktop,
        iconUrl: iconQuery,
        iconSlug: slug,
        iconSource,
        hasCustomIcon,
        canResetIcon,
        createdAt: m.createdAt || '',
        updatedAt: m.updatedAt || (extMeta && extMeta.updatedAt) || '',
    };
}

function findRow(rows, service, appName) {
    if (!service) return null;
    const list = rows || [];
    if (appName) {
        const hit = list.find((r) => r.service === service && (r.appName || APP_NAME) === appName);
        if (hit) return hit;
    }
    return list.find((r) => r.service === service) || null;
}

module.exports = {
    inferAllUsers,
    scopeUids,
    ensureMetaForRow,
    rowToItem,
    findRow,
};
