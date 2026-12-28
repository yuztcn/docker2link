'use strict';

// 通知飞牛桌面即时刷新。
//
// 飞牛桌面前端通过 WebSocket 接收 trim_sac 推送的 entryChange 通知，收到后会立即
// 重新拉取桌面入口列表（getEntryList / getUserDesktop）。trim_sac 只在自身的
// /sac/entry/v1/updateShortcutState 等接口成功更新条目后发出该通知，所以本应用在
// 完成桌面入口数据库写入后，调用 trim_sac 的本地 HTTP 接口把某条已存在条目的
// state 写回当前值（仅刷新 updated_at），以此触发桌面刷新，无需用户刷新页面或
// 重新打开桌面。
//
// 该接口使用 Unix 套接字 /var/run/trim_sac.socket，请求头 Sac-Ts / Sac-Sign 的签名
// 规则为 md5("trim.sac`" + ts + "`" + machineId)，machineId 取自 /usr/trim/etc/machine_id。
// 通知属于增强行为：任何失败都不应影响快捷方式本身的增删改。

const http = require('http');
const fs = require('fs');
const crypto = require('crypto');
const { APP_NAME } = require('./config');
const db = require('./db');
const logger = require('./logger');

const SERVICE_SOURCE = 'trim.app-center';
const NOTIFY_PATH = '/sac/entry/v1/updateShortcutState';
const SAC_SOCKET = process.env.D2L_SAC_SOCKET || '/var/run/trim_sac.socket';
const MACHINE_ID_FILE = process.env.D2L_MACHINE_ID_FILE || '/usr/trim/etc/machine_id';
const REQUEST_TIMEOUT = 1500;

let machineIdCache = '';
let lastErrorLog = { msg: '', at: 0 };

function getMachineId() {
    if (machineIdCache) return machineIdCache;
    try {
        const id = fs.readFileSync(MACHINE_ID_FILE, 'utf8').replace(/[\r\n]/g, '').trim();
        if (id) machineIdCache = id;
    } catch (_e) { /* ignore */ }
    return machineIdCache;
}

function logNotifyError(err) {
    const msg = err && err.message ? err.message : String(err);
    const now = Date.now();
    if (lastErrorLog.msg === msg && now - lastErrorLog.at < 60000) return;
    lastErrorLog = { msg, at: now };
    logger.info('notifyDesktopRefresh failed: ' + msg);
}

// 选择一条本应用已存在的桌面入口作为“触发通知”的目标：优先普通快捷方式，
// 没有时回退到主入口（docker2link.main）。不会改动其他应用的条目。
async function findTargetEntry() {
    const mainService = APP_NAME + '.main';
    const sql = [
        "SELECT service_name, COALESCE(state, 'running') FROM entry",
        'WHERE source = ' + db.escapeSql(SERVICE_SOURCE) + ' AND app_name = ' + db.escapeSql(APP_NAME),
        'ORDER BY (service_name = ' + db.escapeSql(mainService) + ') ASC, id ASC LIMIT 1;',
    ].join(' ');
    const out = await db.runPsql('trim_sac', sql, 5000);
    const line = String(out || '').trim().split('\n')[0] || '';
    const sep = line.indexOf('|');
    if (sep <= 0) return null;
    return { service: line.slice(0, sep), state: line.slice(sep + 1) || 'running' };
}

function postToSac(payload) {
    return new Promise((resolve, reject) => {
        const body = Buffer.from(payload, 'utf8');
        const ts = String(Date.now());
        const mid = getMachineId();
        if (!mid) {
            reject(new Error('未读取到 machine id'));
            return;
        }
        const sign = crypto.createHash('md5').update('trim.sac`' + ts + '`' + mid, 'utf8').digest('hex');
        let settled = false;
        let timer = null;
        const finish = (err, val) => {
            if (settled) return;
            settled = true;
            if (timer) clearTimeout(timer);
            if (err) reject(err);
            else resolve(val);
        };
        let req;
        try {
            req = http.request({
                socketPath: SAC_SOCKET,
                path: NOTIFY_PATH,
                method: 'POST',
                headers: {
                    Host: 'unix',
                    'Content-Type': 'application/json',
                    'Content-Length': body.length,
                    'Sac-Ts': ts,
                    'Sac-Sign': sign,
                    Connection: 'close',
                },
            }, (res) => {
                let data = '';
                res.setEncoding('utf8');
                res.on('data', (chunk) => { data += chunk; });
                res.on('end', () => finish(null, { status: res.statusCode, body: data }));
                res.on('error', (err) => finish(err));
            });
        } catch (err) {
            reject(err);
            return;
        }
        timer = setTimeout(() => {
            try { req.destroy(); } catch (_e) { /* ignore */ }
            finish(new Error('请求 trim_sac 超时'));
        }, REQUEST_TIMEOUT);
        req.on('error', (err) => finish(err));
        req.end(body);
    });
}

// 触发飞牛桌面即时刷新；失败仅记录日志（同一错误 60 秒内只记一次），不抛异常。
async function notifyDesktopRefresh() {
    try {
        if (!SAC_SOCKET || !fs.existsSync(SAC_SOCKET)) return false;
        const target = await findTargetEntry();
        if (!target) return false;
        const payload = JSON.stringify({
            appType: 'installed',
            sourceName: SERVICE_SOURCE,
            appName: APP_NAME,
            serviceName: target.service,
            state: target.state,
        });
        const resp = await postToSac(payload);
        let parsed = null;
        try { parsed = JSON.parse(resp.body); } catch (_e) { parsed = null; }
        if (!parsed || parsed.code !== 0) {
            throw new Error('trim_sac 返回异常（HTTP ' + resp.status + '）：' + String(resp.body || '').slice(0, 200));
        }
        return true;
    } catch (err) {
        logNotifyError(err);
        return false;
    }
}

module.exports = { notifyDesktopRefresh };
