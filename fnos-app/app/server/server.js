'use strict';

// docker2link 后端服务（仅使用 Node.js 内置模块）。
// 通过飞牛统一网关的 Unix 套接字 ${TRIM_APPDEST}/app.sock 提供界面与接口，
// 也可在设置 D2L_PORT 时额外监听本机 TCP 端口用于调试。

const http = require('http');
const fs = require('fs');
const path = require('path');
const config = require('./lib/config');
const icons = require('./lib/icons');
const logger = require('./lib/logger');
const { sendJson } = require('./lib/http-utils');
const { handleApi } = require('./lib/api');
const { serveStatic } = require('./lib/static');

const { VERSION, SOCKET_PATH, GATEWAY_PREFIX, LEGACY_PREFIX } = config;

// ---------------------------------------------------------------------------
// HTTP 请求入口
// ---------------------------------------------------------------------------

async function requestHandler(req, res) {
    const started = Date.now();
    const rawUrl = String(req.url || '/');
    let logPath = rawUrl;
    res.on('finish', () => {
        if (rawUrl.indexOf('/api/icon') >= 0 || rawUrl.indexOf('/api/container-icon') >= 0) return;
        const ms = Date.now() - started;
        const uid = req.headers['x-trim-userid'] || '';
        logger.info(`${req.method} ${logPath} -> ${res.statusCode} (${ms}ms) uid=${uid}`);
    });

    try {
        const parsed = new URL(rawUrl, 'http://localhost');
        let pathname = parsed.pathname;
        // 处理网关可能带上的 /app/docker2link 前缀
        if (pathname === GATEWAY_PREFIX || pathname === LEGACY_PREFIX) {
            if (req.method === 'GET' || req.method === 'HEAD') {
                res.writeHead(302, { Location: GATEWAY_PREFIX + '/' + (parsed.search || '') });
                res.end();
                return;
            }
        }
        if (pathname.indexOf(GATEWAY_PREFIX + '/') === 0) {
            pathname = pathname.slice(GATEWAY_PREFIX.length) || '/';
        } else if (pathname.indexOf(LEGACY_PREFIX + '/') === 0) {
            pathname = pathname.slice(LEGACY_PREFIX.length) || '/';
        }
        logPath = pathname + (parsed.search || '');

        if (pathname.indexOf('/api/') === 0) {
            await handleApi(req, res, pathname, parsed);
            return;
        }
        serveStatic(req, res, pathname, String(req.method || 'GET').toUpperCase());
    } catch (err) {
        const status = err && Number.isFinite(err.status) ? err.status : 500;
        const message = err && err.message ? err.message : '服务内部错误';
        if (status >= 500) logger.info('ERROR ' + (err && err.stack ? err.stack : message));
        try {
            if (!res.headersSent) {
                sendJson(res, status, { ok: false, error: message });
            } else {
                res.end();
            }
        } catch (_e) { /* ignore */ }
    }
}

// ---------------------------------------------------------------------------
// 启动与优雅退出
// ---------------------------------------------------------------------------

const servers = [];

function listenUnix(sockPath) {
    return new Promise((resolve, reject) => {
        try {
            fs.mkdirSync(path.dirname(sockPath), { recursive: true });
            if (process.platform !== 'win32') fs.chmodSync(path.dirname(sockPath), 0o755);
        } catch (_e) { /* ignore */ }
        try {
            if (fs.existsSync(sockPath)) fs.unlinkSync(sockPath);
        } catch (_e) { /* ignore */ }
        const srv = http.createServer(requestHandler);
        servers.push(srv);
        const onError = (err) => reject(err);
        srv.once('error', onError);
        srv.listen(sockPath, () => {
            srv.removeListener('error', onError);
            try { fs.chmodSync(sockPath, 0o666); } catch (_e) { /* ignore */ }
            resolve();
        });
    });
}

function listenTcp(port, host) {
    return new Promise((resolve, reject) => {
        const srv = http.createServer(requestHandler);
        servers.push(srv);
        const onError = (err) => reject(err);
        srv.once('error', onError);
        srv.listen(port, host, () => {
            srv.removeListener('error', onError);
            resolve();
        });
    });
}

let shuttingDown = false;

function shutdown(reason) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('shutting down (' + reason + ')');
    let pending = servers.length;
    const done = () => {
        if (pending <= 0) process.exit(0);
    };
    for (const srv of servers) {
        try {
            srv.close(() => { pending -= 1; done(); });
        } catch (_e) {
            pending -= 1;
        }
    }
    try { if (fs.existsSync(SOCKET_PATH)) fs.unlinkSync(SOCKET_PATH); } catch (_e) { /* ignore */ }
    setTimeout(() => process.exit(0), 800).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('uncaughtException', (err) => {
    console.error('[' + logger.nowIso() + '] uncaughtException: ' + (err && err.stack ? err.stack : err));
});
process.on('unhandledRejection', (err) => {
    console.error('[' + logger.nowIso() + '] unhandledRejection: ' + (err && err.stack ? err.stack : err));
});

async function main() {
    try {
        icons.syncUiIcons();
    } catch (err) {
        logger.info('syncUiIcons failed: ' + (err && err.message ? err.message : err));
    }
    // 校准本应用条目的 app_id：重装/升级后 app id 会变化，旧 id 会让桌面不显示快捷方式。
    try {
        const db = require('./lib/db');
        const sql = require('./lib/shortcuts/sql');
        const appId = await db.getAppId();
        if (appId) {
            await sql.runTx([sql.sqlSyncAppId(appId)]);
            logger.info(`app_id synced to ${appId} for docker2link entries`);
        }
    } catch (err) {
        logger.info('app_id sync failed: ' + (err && err.message ? err.message : err));
    }
    // 自愈：重建 entry 行丢失但桌面条目仍在的快捷方式（升级/卸载流程清理 entry 所致）。
    try {
        const store = require('./lib/store');
        const healed = await store.reconcileMissingEntries();
        if (healed && Array.isArray(healed.healed) && healed.healed.length) {
            logger.info('reconciled lost shortcuts: ' + healed.healed.join(', '));
        }
    } catch (err) {
        logger.info('reconcile failed: ' + (err && err.message ? err.message : err));
    }
    if (process.platform !== 'win32') {
        await listenUnix(SOCKET_PATH);
        logger.info(`docker2link server ${VERSION} listening on unix:${SOCKET_PATH}`);
    }
    const port = parseInt(process.env.D2L_PORT || (process.platform === 'win32' ? process.env.PORT : '') || '', 10);
    if (Number.isFinite(port) && port > 0) {
        const host = process.env.D2L_HOST || '127.0.0.1';
        await listenTcp(port, host);
        logger.info(`docker2link server ${VERSION} listening on http://${host}:${port}`);
    }
    if (process.platform === 'win32' && !(Number.isFinite(port) && port > 0)) {
        throw new Error('D2L_PORT/PORT is required on win32 for local testing');
    }
}

main().catch((err) => {
    console.error('[' + logger.nowIso() + '] failed to start: ' + (err && err.stack ? err.stack : err));
    process.exit(1);
});
