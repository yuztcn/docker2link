'use strict';

// 快捷方式业务层：把飞牛桌面数据库（trim_sac.entry / user_desktop_entry）、
// 本地元数据（shortcuts.json）与图标文件串联起来。

const { APP_NAME, PUBLIC_HOST } = require('./config');
const db = require('./db');
const docker = require('./docker');
const icons = require('./icons');
const logger = require('./logger');
const { AppError } = require('./errors');
const {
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
    parseDockerService,
    kindFromService,
} = require('./shortcuts/fields');
const meta = require('./shortcuts/meta');
const { readExternalIcon, resolveExternalOriginalIcon, isOurIconPath } = require('./shortcuts/external');
const { iconFetchUrls, parseUserUrl, buildDisplayUrl } = require('./shortcuts/url');
const sql = require('./shortcuts/sql');
const view = require('./shortcuts/view');
const desktopNotify = require('./desktop-notify');

// 所有写操作串行执行，避免并发请求同时改写数据库与 shortcuts.json。
let chain = Promise.resolve();
function serialize(fn) {
    const run = chain.then(fn, fn);
    chain = run.then(() => undefined, () => undefined);
    return run;
}

async function loadRows() {
    try {
        return await db.listEntryRows();
    } catch (err) {
        throw new AppError('读取飞牛桌面数据失败：' + (err.message || err), 500);
    }
}

// 把本应用所有条目的 app_id 校准为当前应用中心记录 id（幂等，失败不影响业务）。
// 重装/升级后 app id 变化，旧 id 会让桌面不显示快捷方式，故在每次列表读取时顺手校准。
async function syncAppIds() {
    try {
        const appId = await readAppId();
        if (!appId) return;
        await sql.runTx([sql.sqlSyncAppId(appId)]);
    } catch (err) {
        logger.error('syncAppIds', err);
    }
}

// ---------------------------------------------------------------------------
// 自愈：重建 entry 行丢失、但桌面条目（user_desktop_entry）仍在的快捷方式
// ---------------------------------------------------------------------------

// 飞牛卸载器会在升级/卸载流程中清理 entry 表里 app_name='docker2link' 的行，
// 而 user_desktop_entry 行保留。entry 行缺失时桌面不再渲染这些快捷方式，
// 表现为“偶发丢失、没有规律”。这里以现存 user_desktop_entry 行为准重建
// entry 行（不做任何 is_deleted 改写，可见范围与丢失前完全一致）：
//   - Docker 快捷方式：service_name 自带容器名与端口，可直接还原（容器已删除则跳过）；
//   - 自定义地址：需要本地元数据还原地址，元数据缺失时跳过（保留可见性行，待用户重加）。
// 图标优先复用本地缓存文件（图标目录在升级后保留），缺失时本地生成默认图，不访问网络。
const reconcileSkipped = new Set();

async function reconcileMissingEntries() {
    return serialize(async () => {
        let orphans = [];
        try {
            orphans = await db.listOrphanRows();
        } catch (err) {
            logger.error('reconcile listOrphanRows', err);
            return { healed: [] };
        }
        const pending = orphans.filter((o) => o && o.service && !reconcileSkipped.has(o.service));
        if (pending.length === 0) return { healed: [] };

        const appId = await readAppId();
        if (!appId) return { healed: [] };

        const stmts = [];
        const healed = [];
        for (const o of pending) {
            const service = String(o.service || '');
            const ude = Array.isArray(o.ude) ? o.ude : [];
            const m = meta.getEntry(service) || null;
            let kind = '';
            let title = '';
            let parts = null;
            let openType = 'url';
            let iconSlug = '';
            let container = '';

            if (service.indexOf(SERVICE_PREFIX_DOCKER) === 0) {
                const dc = parseDockerService(service);
                if (!dc) {
                    logger.info('reconcile: skip unparsable service ' + service);
                    reconcileSkipped.add(service);
                    continue;
                }
                // 容器已不存在时不重建，避免复活已删除容器的僵尸快捷方式。
                let info = null;
                try {
                    info = await docker.inspectContainer(dc.container);
                } catch (_e) { info = null; }
                if (!info) {
                    logger.info('reconcile: skip, container missing: ' + dc.container);
                    reconcileSkipped.add(service);
                    continue;
                }
                kind = 'docker';
                container = info.name || dc.container;
                // 图标 slug 与创建时同源（sanitizeSlug：小写+连字符），确保能复用既有图标文件；
                // safeSlug 不做小写化，会导致大小写不一致而找不到磁盘上的图标。
                iconSlug = sanitizeSlug((m && m.iconSlug) || (dc.container + '-p' + dc.port));
                title = clampTitle((m && m.title) || dc.container) || dc.container;
                parts = {
                    protocol: (m && m.protocol) || 'http',
                    port: String((m && m.port) || dc.port),
                    path: (m && m.path) || '/',
                    host: (m && m.host) || '',
                };
                openType = (m && m.openType === 'iframe') ? 'iframe' : 'url';
            } else {
                // 自定义地址没有元数据时无法可靠还原地址，跳过（保留可见性行，待用户重新添加）。
                if (!m) {
                    logger.info('reconcile: skip custom without meta: ' + service);
                    reconcileSkipped.add(service);
                    continue;
                }
                kind = 'custom';
                iconSlug = icons.safeSlug(m.iconSlug || sanitizeSlug(service.split('.').pop()));
                title = clampTitle(m.title) || service;
                parts = {
                    protocol: m.protocol || 'http',
                    port: String(m.port || ''),
                    path: m.path || '/',
                    host: m.host || '',
                };
                openType = m.openType === 'iframe' ? 'iframe' : 'url';
            }

            let iconSource = 'existing';
            try {
                iconSource = icons.ensureLocalIcon(iconSlug, title);
            } catch (err) {
                logger.error('reconcile ensureLocalIcon', err);
            }

            stmts.push(sql.sqlUpsertEntry(service, title, iconSlug, openType, parts, appId));
            healed.push(service);

            // 元数据缺失时补一份，避免下次升级/清理再次丢上下文。
            if (!m) {
                meta.setEntry(service, {
                    service,
                    kind,
                    title,
                    container,
                    image: '',
                    host: parts.host,
                    port: parts.port,
                    path: parts.path,
                    protocol: parts.protocol,
                    openType,
                    allUsers: view.inferAllUsers(ude, []),
                    iconSlug,
                    iconSource,
                    createdAt: '',
                    updatedAt: new Date().toISOString(),
                });
            }
        }

        if (stmts.length === 0) return { healed: [] };
        try {
            await sql.runTx(stmts);
        } catch (err) {
            logger.error('reconcile runTx', err);
            return { healed: [] };
        }
        meta.saveMeta();
        logger.info('reconcile: rebuilt ' + healed.length + ' lost shortcut(s): ' + healed.join(', '));
        await notifyDesktop();
        return { healed };
    });
}

// 数据库写入完成后通知飞牛桌面刷新（失败不影响业务操作）。
async function notifyDesktop() {
    try {
        await desktopNotify.notifyDesktopRefresh();
    } catch (err) {
        logger.error('notifyDesktop', err);
    }
}

function writeCustomIconOrThrow(slug, dataUrl) {
    if (!icons.writeCustomIcon(slug, dataUrl)) {
        throw new AppError('图标文件格式不正确，请重新选择图片', 400);
    }
}

async function readAppId() {
    try {
        return await db.getAppId();
    } catch (_e) {
        return '';
    }
}

// ---------------------------------------------------------------------------
// 查询
// ---------------------------------------------------------------------------

async function listDesktop(ctx) {
    await syncAppIds();
    await reconcileMissingEntries();
    const rows = await loadRows();
    let changed = false;
    const seen = new Set();
    for (const row of rows) {
        seen.add(row.service);
        if (isOwnApp(row.appName) && view.ensureMetaForRow(row, ctx)) changed = true;
    }
    for (const svc of meta.keys()) {
        if (!seen.has(svc) && !(svc === '') && (svc.indexOf(SERVICE_PREFIX_DOCKER) === 0 || svc.indexOf(SERVICE_PREFIX_CUSTOM) === 0)) {
            meta.deleteEntry(svc);
            changed = true;
        } else if (!seen.has(svc) && meta.getEntry(svc) && meta.getEntry(svc).kind === 'external') {
            meta.deleteEntry(svc);
            changed = true;
        }
    }
    if (changed) meta.saveMeta();
    return rows.map((row) => view.rowToItem(row, ctx));
}

async function getItem(service, ctx, appName) {
    const rows = await db.listEntryRows();
    const row = view.findRow(rows, service, appName);
    if (!row) return null;
    if (isOwnApp(row.appName)) view.ensureMetaForRow(row, ctx);
    return view.rowToItem(row, ctx);
}

// ---------------------------------------------------------------------------
// 增删改
// ---------------------------------------------------------------------------

async function createShortcut(input, ctx) {
    return serialize(async () => {
        const mode = input.mode === 'custom' ? 'custom' : 'docker';
        const openType = input.openType === 'iframe' ? 'iframe' : 'url';
        const allUsers = input.allUsers !== false;
        const customIconData = (typeof input.iconData === 'string' && input.iconData.trim()) ? input.iconData.trim() : '';
        let title = clampTitle(input.title);
        let service = '';
        let iconSlug = '';
        let container = '';
        let image = '';
        const kind = mode;
        let parsed;
        let existed = false;

        const rows = await loadRows();
        const existingServices = new Set(rows.map((r) => r.service));

        if (mode === 'docker') {
            const cname = String(input.container || '').trim();
            if (!cname || /[\s;'"`$\\]/.test(cname)) throw new AppError('请选择要添加的 Docker 容器', 400);
            const info = await docker.inspectContainer(cname);
            if (!info) throw new AppError('未找到容器「' + cname + '」，请确认容器仍然存在', 404);

            if (typeof input.url === 'string' && input.url.trim()) {
                parsed = parseUserUrl(input.url, ctx.host);
            } else {
                const portNum = parseInt(input.port, 10);
                if (!Number.isFinite(portNum) || portNum < 1 || portNum > 65535) throw new AppError('请填写正确的地址或端口', 400);
                parsed = {
                    protocol: input.protocol === 'https' ? 'https' : 'http',
                    port: String(portNum),
                    path: normalizePath(input.path || '/'),
                    host: '',
                    fullUrl: '',
                };
            }
            if (!title) title = clampTitle(cname);
            container = info.name || cname;
            image = info.image || '';
            const suffix = cname + '-p' + parsed.port;
            service = SERVICE_PREFIX_DOCKER + suffix;
            iconSlug = sanitizeSlug(suffix);
            existed = existingServices.has(service);

            // 飞牛桌面已存在同一容器的快捷方式（例如牛管家创建的 cowbutler.docker.<容器>-p<端口>）：
            // 不重复创建，直接更新其标题/地址/打开方式/可见范围，保留原有归属与图标。
            const extRow = rows.find((r) => {
                if (isOwnApp(r.appName)) return false;
                const idx = r.service.lastIndexOf('.docker.');
                if (idx < 0) return false;
                return r.service.slice(idx + '.docker.'.length).toLowerCase() === suffix.toLowerCase();
            });
            if (extRow && !existed) {
                let adoptTitle = title;
                if (!adoptTitle || adoptTitle === clampTitle(cname)) {
                    const prevTitle = clampTitle(decodeTitle(extRow.title));
                    if (prevTitle) adoptTitle = prevTitle;
                }
                if (!adoptTitle) adoptTitle = clampTitle(cname);
                let adoptIcon = '';
                if (customIconData) {
                    writeCustomIconOrThrow(iconSlug, customIconData);
                    adoptIcon = sql.iconPathFor(iconSlug);
                }
                try {
                    await sql.runTx([
                        sql.sqlUpdateExternalEntry(extRow.appName, extRow.service, adoptTitle, parsed, openType, adoptIcon),
                        sql.sqlExternalScope(extRow.service, ctx.uid, allUsers, ctx.users, extRow.appName),
                    ]);
                } catch (err) {
                    throw new AppError('写入飞牛桌面数据失败：' + (err.message || err), 500);
                }
                if (adoptIcon) {
                    const prevMeta = meta.getEntry(extRow.service) || {};
                    meta.setEntry(extRow.service, Object.assign({}, prevMeta, {
                        kind: 'external',
                        app: extRow.appName,
                        iconSlug,
                        originalIcon: prevMeta.originalIcon || (isOurIconPath(extRow.icon) ? '' : String(extRow.icon || '')),
                        updatedAt: new Date().toISOString(),
                    }));
                    meta.saveMeta();
                }
                await notifyDesktop();
                const item = await getItem(extRow.service, ctx, extRow.appName);
                return { item, created: false };
            }
        } else {
            if (!title) throw new AppError('名称不能为空（最多 200 字）', 400);
            parsed = parseUserUrl(input.url, ctx.host);
            const hostBase = String(parsed.host || (PUBLIC_HOST || ctx.host || 'local')).replace(/\./g, '-');
            const pathPart = parsed.path && parsed.path !== '/' ? '-' + parsed.path : '';
            const base = sanitizeSlug(hostBase + '-' + parsed.port + pathPart).slice(0, 30) || 'link';
            let suffix = base;
            let n = 1;
            while (existingServices.has(SERVICE_PREFIX_CUSTOM + suffix) || meta.getEntry(SERVICE_PREFIX_CUSTOM + suffix)) {
                n += 1;
                suffix = base + '-' + n;
            }
            service = SERVICE_PREFIX_CUSTOM + suffix;
            iconSlug = sanitizeSlug(suffix);
        }

        const finalParts = parsed;
        const faviconUrls = iconFetchUrls(finalParts, kind, ctx.host);

        let iconSource = 'generated';
        if (customIconData) {
            writeCustomIconOrThrow(iconSlug, customIconData);
            iconSource = 'custom';
        } else {
            try {
                iconSource = await icons.ensureIcon(iconSlug, title, faviconUrls);
            } catch (err) {
                logger.error('ensureIcon', err);
            }
        }

        const appId = await readAppId();
        const scope = view.scopeUids(ctx, allUsers);
        try {
            await sql.runTx([
                sql.sqlUpsertEntry(service, title, iconSlug, openType, finalParts, appId),
                sql.sqlSetScope(service, scope, ctx.users),
            ]);
        } catch (err) {
            throw new AppError('写入飞牛桌面数据失败：' + (err.message || err), 500);
        }

        const nowIso = new Date().toISOString();
        const prev = meta.getEntry(service) || {};
        meta.setEntry(service, {
            service,
            kind,
            title,
            container,
            image,
            host: finalParts.host || '',
            port: finalParts.port,
            path: finalParts.path,
            protocol: finalParts.protocol,
            openType,
            allUsers,
            iconSlug,
            iconSource,
            createdAt: prev.createdAt || nowIso,
            updatedAt: nowIso,
        });
        meta.saveMeta();
        await notifyDesktop();
        const item = await getItem(service, ctx);
        return { item, created: !existed };
    });
}

async function updateShortcut(input, ctx) {
    return serialize(async () => {
        const service = String(input.service || '').trim();
        const appParam = String(input.app || '').trim();
        if (!service) throw new AppError('缺少 service 参数', 400);
        const rows = await loadRows();
        const row = view.findRow(rows, service, appParam);
        const ownRow = row ? isOwnApp(row.appName) : false;
        let m = (ownRow || !row) ? meta.getEntry(service) : null;
        if (!row && !m) throw new AppError('快捷方式不存在或已被移除', 404);
        if (row && ownRow && !m) {
            view.ensureMetaForRow(row, ctx);
            m = meta.getEntry(service);
        }
        const title = clampTitle(input.title);
        if (!title) throw new AppError('名称不能为空（最多 200 字）', 400);

        const oldParts = row ? parseEntryUrl(row.url) : {
            protocol: m.protocol || 'http', port: m.port || '', path: m.path || '/', host: m.host || '',
        };
        let parts = oldParts;
        if (typeof input.url === 'string' && input.url.trim()) {
            parts = parseUserUrl(input.url, ctx.host);
        }
        const openType = input.openType === 'iframe' ? 'iframe' : 'url';
        const allUsers = input.allUsers === true;
        const customIconData = (typeof input.iconData === 'string' && input.iconData.trim()) ? input.iconData.trim() : '';
        const resetIcon = input.iconReset === true || input.iconAction === 'reset';
        const scope = view.scopeUids(ctx, allUsers);

        if (row && !ownRow) {
            // 其它应用（例如牛管家）创建的快捷方式：原地更新，不改变其 app_name 归属；默认保留原图标。
            let externalIconOverride = '';
            if (customIconData) {
                const extSlug = icons.safeSlug(extractIconSlug(row.icon) || sanitizeSlug(service.split('.').pop()));
                writeCustomIconOrThrow(extSlug, customIconData);
                externalIconOverride = sql.iconPathFor(extSlug);
                const prevMeta = meta.getEntry(service) || {};
                meta.setEntry(service, Object.assign({}, prevMeta, {
                    kind: 'external',
                    app: row.appName,
                    iconSlug: extSlug,
                    originalIcon: prevMeta.originalIcon || (isOurIconPath(row.icon) ? '' : String(row.icon || '')),
                    updatedAt: new Date().toISOString(),
                }));
                meta.saveMeta();
            } else if (resetIcon) {
                const oldOverrideSlug = extractIconSlug(row.icon);
                const origIcon = resolveExternalOriginalIcon(row);
                if (origIcon) {
                    externalIconOverride = origIcon;
                    meta.deleteEntry(service);
                    meta.saveMeta();
                    if (oldOverrideSlug && oldOverrideSlug !== extractIconSlug(origIcon) && !meta.hasIconSlug(oldOverrideSlug)) {
                        icons.removeIcon(oldOverrideSlug);
                    }
                }
            }
            try {
                await sql.runTx([
                    sql.sqlUpdateExternalEntry(row.appName, service, title, parts, openType, externalIconOverride),
                    sql.sqlExternalScope(service, ctx.uid, allUsers, ctx.users, row.appName),
                ]);
            } catch (err) {
                throw new AppError('写入飞牛桌面数据失败：' + (err.message || err), 500);
            }
            await notifyDesktop();
            const item = await getItem(service, ctx, row.appName);
            return { item };
        }

        const kind = (m && m.kind) || kindFromService(service);
        const iconSlug = icons.safeSlug((m && m.iconSlug) || extractIconSlug(row && row.icon) || sanitizeSlug(service.split('.').pop()));
        let iconSource = (m && m.iconSource) || '';

        if (customIconData) {
            writeCustomIconOrThrow(iconSlug, customIconData);
            iconSource = 'custom';
        } else if (resetIcon) {
            try {
                iconSource = await icons.ensureIcon(iconSlug, title, iconFetchUrls(parts, kind, ctx.host));
            } catch (err) {
                logger.error('ensureIcon', err);
                iconSource = 'generated';
            }
        } else if (!icons.iconExists(iconSlug)) {
            try {
                iconSource = await icons.ensureIcon(iconSlug, title, iconFetchUrls(parts, kind, ctx.host));
            } catch (err) {
                logger.error('ensureIcon', err);
            }
        }

        const appId = await readAppId();
        try {
            await sql.runTx([
                sql.sqlUpsertEntry(service, title, iconSlug, openType, parts, appId),
                sql.sqlSetScope(service, scope, ctx.users),
            ]);
        } catch (err) {
            throw new AppError('写入飞牛桌面数据失败：' + (err.message || err), 500);
        }

        const nowIso = new Date().toISOString();
        const nextMeta = Object.assign({}, m || {}, {
            service,
            kind,
            title,
            host: parts.host || '',
            port: parts.port,
            path: parts.path,
            protocol: parts.protocol,
            openType,
            allUsers,
            iconSlug,
            createdAt: (m && m.createdAt) || nowIso,
            updatedAt: nowIso,
        });
        if (iconSource) nextMeta.iconSource = iconSource;
        meta.setEntry(service, nextMeta);
        meta.saveMeta();
        await notifyDesktop();
        const item = await getItem(service, ctx);
        return { item };
    });
}

async function deleteShortcut(input, ctx) {
    return serialize(async () => {
        const service = String(input.service || '').trim();
        const appParam = String(input.app || '').trim();
        if (!service) throw new AppError('缺少 service 参数', 400);
        const rows = await loadRows();
        const row = view.findRow(rows, service, appParam);
        const m = meta.getEntry(service);
        if (!row && !m) throw new AppError('快捷方式不存在或已被移除', 404);
        const appName = row ? (row.appName || APP_NAME) : (appParam || APP_NAME);
        const own = isOwnApp(appName);
        try {
            await sql.runTx([
                'DELETE FROM user_desktop_entry WHERE app_name = ' + sql.q(appName) + ' AND service_name = ' + sql.q(service) + ';',
                'DELETE FROM entry WHERE source = ' + sql.q(SERVICE_SOURCE) + ' AND app_name = ' + sql.q(appName) + ' AND service_name = ' + sql.q(service) + ';',
            ]);
        } catch (err) {
            throw new AppError('移除飞牛桌面数据失败：' + (err.message || err), 500);
        }
        let slug = '';
        if (own) {
            slug = (m && m.iconSlug) || (row && extractIconSlug(row.icon)) || '';
            meta.deleteEntry(service);
            meta.saveMeta();
        } else {
            // 外部快捷方式默认使用其它应用的图标文件，仅当其改用了本应用图标（自定义图标）时才清理。
            const iconPath = String((row && row.icon) || '');
            if (isOurIconPath(iconPath)) {
                slug = extractIconSlug(iconPath) || (meta.getEntry(service) && meta.getEntry(service).iconSlug) || '';
            }
            if (meta.getEntry(service)) {
                meta.deleteEntry(service);
                meta.saveMeta();
            }
        }
        if (slug && !meta.hasIconSlug(slug)) {
            icons.removeIcon(slug);
        }
        await notifyDesktop();
        return { ok: true };
    });
}

async function toggleShortcut(input, ctx) {
    return serialize(async () => {
        const service = String(input.service || '').trim();
        const appParam = String(input.app || '').trim();
        if (!service) throw new AppError('缺少 service 参数', 400);
        const rows = await loadRows();
        const row = view.findRow(rows, service, appParam);
        const ownRow = row ? isOwnApp(row.appName) : false;
        let m = (ownRow || !row) ? meta.getEntry(service) : null;
        if (row && ownRow && !m) {
            view.ensureMetaForRow(row, ctx);
            m = meta.getEntry(service);
        }
        if (!m && !row) throw new AppError('快捷方式不存在或已被移除', 404);
        const appName = row ? (row.appName || APP_NAME) : APP_NAME;
        const allUsers = typeof (m && m.allUsers) === 'boolean' ? m.allUsers : view.inferAllUsers(row && row.ude, ctx.users);
        const scope = view.scopeUids(ctx, allUsers);
        const stmts = [];
        if (row && !ownRow) {
            // 其它应用的快捷方式：只切换当前用户自己的桌面条目，不改动其他用户。
            if (input.on) stmts.push(sql.sqlExternalScope(service, ctx.uid, true, ctx.users, appName));
            else stmts.push(sql.sqlHide(service, [ctx.uid], appName));
        } else if (input.on) {
            if (!row) {
                const parts = {
                    protocol: m.protocol || 'http', port: m.port || '', path: m.path || '/', host: m.host || '',
                };
                const title = clampTitle(m.title || service);
                const iconSlug = icons.safeSlug(m.iconSlug || sanitizeSlug(service.split('.').pop()));
                const appId = await readAppId();
                stmts.push(sql.sqlUpsertEntry(service, title, iconSlug, m.openType === 'iframe' ? 'iframe' : 'url', parts, appId));
            }
            stmts.push(sql.sqlSetScope(service, scope, ctx.users, appName));
        } else {
            stmts.push(sql.sqlHide(service, scope, appName));
        }
        try {
            await sql.runTx(stmts);
        } catch (err) {
            throw new AppError('更新桌面显示状态失败：' + (err.message || err), 500);
        }
        await notifyDesktop();
        const item = await getItem(service, ctx, appName);
        return { item };
    });
}

// ---------------------------------------------------------------------------
// 图标
// ---------------------------------------------------------------------------

async function getIconByService(service, size, appParam) {
    const app = String(appParam || '').trim();
    let rows = [];
    try {
        rows = await db.listEntryRows();
    } catch (_e) {
        rows = [];
    }
    const row = view.findRow(rows, service, app);
    if (row && !isOwnApp(row.appName)) {
        const ext = readExternalIcon(row, size);
        if (ext) return ext;
        const extSlug = extractIconSlug(row.icon);
        if (extSlug) {
            const buf = icons.getIconFile(extSlug, size);
            if (buf) return buf;
        }
        return null;
    }
    let slug = (meta.getEntry(service) && meta.getEntry(service).iconSlug) || '';
    if (!slug && row) slug = extractIconSlug(row.icon);
    if (!slug) return null;
    return icons.getIconFile(slug, size);
}

// 编辑快捷方式时“恢复默认图标”的预览（不落盘）：
//   - 本应用快捷方式：按当前地址重新提取站点图标，抓不到则返回生成的默认图；
//   - 外部快捷方式：返回更换图标前的原始图标（若可恢复）。
async function previewAutoIcon(service, size, appParam, ctx) {
    let rows = [];
    try {
        rows = await db.listEntryRows();
    } catch (_e) {
        rows = [];
    }
    const row = view.findRow(rows, service, appParam);
    if (!row) return null;
    if (!isOwnApp(row.appName)) {
        const orig = resolveExternalOriginalIcon(row);
        if (!orig) return null;
        return readExternalIcon({ icon: orig }, size);
    }
    const m = (row.appName && isOwnApp(row.appName) && meta.getEntry(service)) || {};
    const title = decodeTitle(row.title) || m.title || service;
    const parts = parseEntryUrl(row.url);
    const kind = m.kind || kindFromService(service);
    const slug = icons.safeSlug(m.iconSlug || extractIconSlug(row.icon) || sanitizeSlug(service.split('.').pop()));
    try {
        const preview = await icons.previewIcon(slug, title, iconFetchUrls(parts, kind, ctx && ctx.host));
        return preview.buf;
    } catch (_e) {
        return null;
    }
}

module.exports = {
    AppError,
    syncAppIds,
    reconcileMissingEntries,
    listDesktop,
    createShortcut,
    updateShortcut,
    deleteShortcut,
    toggleShortcut,
    getIconByService,
    previewAutoIcon,
    clampTitle,
    sanitizeSlug,
    parseUserUrl,
    buildDisplayUrl,
};
