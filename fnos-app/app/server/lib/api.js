'use strict';

// 应用内部接口（/api/*）：桌面快捷方式管理、Docker 容器列表与图标。

const { APP_NAME, VERSION } = require('./config');
const db = require('./db');
const docker = require('./docker');
const icons = require('./icons');
const store = require('./store');
const { reqHost, sendJson, readJsonBody } = require('./http-utils');

async function buildCtx(req) {
    let users = await db.getUsers();
    let uid = parseInt(String(req.headers['x-trim-userid'] || req.headers['x-d2l-uid'] || ''), 10);
    if (!Number.isFinite(uid) || uid <= 0) uid = users[0] || 1000;
    if (users.indexOf(uid) < 0) users = users.concat([uid]).sort((a, b) => a - b);
    const host = reqHost(req) || '127.0.0.1';
    return {
        uid,
        host,
        users,
        isAdmin: String(req.headers['x-trim-isadmin'] || '').toLowerCase() === 'true',
    };
}

// 容器图标预览缓存：同一容器 + 端口在短时间内只抓一次站点图标
// （前端 img 预览与 meta 查询共用同一结果）。
const previewCache = new Map();
const PREVIEW_TTL = 5 * 60 * 1000;

function getPreviewCache(key) {
    const v = previewCache.get(key);
    if (!v) return null;
    if (Date.now() - v.at > PREVIEW_TTL) {
        previewCache.delete(key);
        return null;
    }
    return v;
}

function setPreviewCache(key, val) {
    previewCache.set(key, { buf: val.buf, source: val.source, at: Date.now() });
    if (previewCache.size > 100) {
        const first = previewCache.keys().next().value;
        previewCache.delete(first);
    }
}

// ---------------------------------------------------------------------------
// 各接口处理
// ---------------------------------------------------------------------------

async function handleDesktop(req, res, method, url) {
    if (method === 'GET') {
        const ctx = await buildCtx(req);
        const items = await store.listDesktop(ctx);
        sendJson(res, 200, {
            ok: true,
            uid: ctx.uid,
            host: ctx.host,
            users: ctx.users.length,
            version: VERSION,
            items,
        });
        return;
    }
    if (method === 'POST') {
        const body = await readJsonBody(req, 4 * 1024 * 1024);
        const ctx = await buildCtx(req);
        const result = await store.createShortcut(body, ctx);
        sendJson(res, 200, {
            ok: true,
            created: result.created,
            item: result.item,
            message: result.created ? '已添加到飞牛桌面' : '已更新桌面图标',
        });
        return;
    }
    if (method === 'PUT') {
        const body = await readJsonBody(req, 4 * 1024 * 1024);
        const ctx = await buildCtx(req);
        const result = await store.updateShortcut(body, ctx);
        sendJson(res, 200, { ok: true, item: result.item, message: '已保存' });
        return;
    }
    if (method === 'DELETE') {
        let service = url.searchParams.get('service') || '';
        let app = url.searchParams.get('app') || '';
        if (!service) {
            try {
                const body = await readJsonBody(req, 64 * 1024);
                service = body.service || '';
                if (!app) app = body.app || '';
            } catch (_e) { /* ignore */ }
        }
        const ctx = await buildCtx(req);
        await store.deleteShortcut({ service, app }, ctx);
        sendJson(res, 200, { ok: true, message: '已移除' });
        return;
    }
    sendJson(res, 405, { ok: false, error: '不支持的请求方法' });
}

async function handleToggle(req, res, method) {
    if (method !== 'POST') {
        sendJson(res, 405, { ok: false, error: '不支持的请求方法' });
        return;
    }
    const body = await readJsonBody(req);
    const ctx = await buildCtx(req);
    const result = await store.toggleShortcut({ service: body.service, app: body.app, on: Boolean(body.on) }, ctx);
    sendJson(res, 200, { ok: true, item: result.item });
}

async function handleContainers(res) {
    const data = await docker.listContainers();
    sendJson(res, 200, {
        ok: true,
        containers: data.containers,
        dockerError: data.ok ? '' : (data.error || 'Docker 不可用'),
    });
}

async function handleIcon(req, res, method, url) {
    const service = url.searchParams.get('service') || '';
    const app = url.searchParams.get('app') || '';
    const size = url.searchParams.get('size') === '256' ? 256 : 64;
    let buf = null;
    if (url.searchParams.get('preview') === '1') {
        const ctx = await buildCtx(req);
        buf = await store.previewAutoIcon(service, size, app, ctx);
    } else {
        buf = await store.getIconByService(service, size, app);
    }
    if (!buf) {
        sendJson(res, 404, { ok: false, error: '图标不存在' });
        return;
    }
    res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': buf.length,
        'Cache-Control': 'no-store',
    });
    res.end(method === 'HEAD' ? undefined : buf);
}

// 选择容器时提取容器 Web 界面的图标（favicon），抓不到则返回与保存时一致的生成图标。
async function handleContainerIcon(res, method, url) {
    const cname = String(url.searchParams.get('container') || '').trim();
    if (!cname || /[\s;'"`$\\]/.test(cname)) {
        sendJson(res, 400, { ok: false, error: '缺少容器名' });
        return;
    }
    const info = await docker.inspectContainer(cname);
    if (!info) {
        sendJson(res, 404, { ok: false, error: '容器不存在' });
        return;
    }
    const ports = Array.isArray(info.ports) ? info.ports : [];
    let portNum = parseInt(url.searchParams.get('port') || '', 10);
    if (!Number.isFinite(portNum) || portNum < 1 || portNum > 65535) {
        portNum = ports.length ? Number(ports[0].hostPort) : 0;
    }
    const allowed = ports.some((p) => Number(p.hostPort) === portNum);
    if (!allowed) portNum = ports.length ? Number(ports[0].hostPort) : 0;
    const port = portNum > 0 ? String(portNum) : '';
    const origin = port ? 'http://127.0.0.1:' + port + '/' : null;
    const cacheKey = cname + '|' + port;
    let preview = getPreviewCache(cacheKey);
    if (!preview) {
        const slug = icons.safeSlug(cname + (port ? '-p' + port : ''));
        preview = await icons.previewIcon(slug, info.name || cname, origin);
        setPreviewCache(cacheKey, preview);
    }
    const source = preview.source === 'favicon' ? 'favicon' : 'generated';
    if (url.searchParams.get('meta') === '1') {
        sendJson(res, 200, { ok: true, source });
        return;
    }
    const buf = preview.buf;
    res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': buf.length,
        'X-Icon-Source': source,
        'Cache-Control': 'no-store',
    });
    res.end(method === 'HEAD' ? undefined : buf);
}

// ---------------------------------------------------------------------------
// 路由分发
// ---------------------------------------------------------------------------

async function handleApi(req, res, pathname, url) {
    const method = String(req.method || 'GET').toUpperCase();

    if (pathname === '/api/health' && method === 'GET') {
        sendJson(res, 200, { ok: true, app: APP_NAME, name: 'Docker快捷方式', version: VERSION });
        return;
    }

    if (pathname === '/api/desktop') {
        await handleDesktop(req, res, method, url);
        return;
    }

    if (pathname === '/api/desktop/toggle') {
        await handleToggle(req, res, method);
        return;
    }

    if (pathname === '/api/containers' && method === 'GET') {
        await handleContainers(res);
        return;
    }

    if (pathname === '/api/icon' && (method === 'GET' || method === 'HEAD')) {
        await handleIcon(req, res, method, url);
        return;
    }

    if (pathname === '/api/container-icon' && (method === 'GET' || method === 'HEAD')) {
        await handleContainerIcon(res, method, url);
        return;
    }

    sendJson(res, 404, { ok: false, error: '接口不存在' });
}

module.exports = { handleApi };
