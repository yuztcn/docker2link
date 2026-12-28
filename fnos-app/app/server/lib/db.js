'use strict';

// 通过本机 psql 访问飞牛系统数据库：
//   - trim_sac：桌面入口（entry）与用户桌面条目（user_desktop_entry）
//   - appcenter：查询本应用在应用中心的 app id

const { spawn, execFile } = require('child_process');
const fs = require('fs');
const { APP_NAME } = require('./config');

const PSQL_BIN = fs.existsSync('/usr/bin/psql') ? '/usr/bin/psql' : 'psql';
const SYS_PATH = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';

function psqlEnv() {
    return Object.assign({}, process.env, { PATH: SYS_PATH, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' });
}

function runPsql(db, sql, timeout) {
    return new Promise((resolve, reject) => {
        let done = false;
        let stdout = '';
        let stderr = '';
        let child;
        try {
            child = spawn(PSQL_BIN, ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', db], {
                env: psqlEnv(),
                stdio: ['pipe', 'pipe', 'pipe'],
            });
        } catch (err) {
            reject(err);
            return;
        }
        const timer = setTimeout(() => {
            if (done) return;
            done = true;
            try { child.kill('SIGKILL'); } catch (_e) { /* ignore */ }
            reject(new Error('访问数据库超时'));
        }, timeout || 15000);
        child.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
        child.stderr.on('data', (d) => { stderr += d.toString('utf8'); });
        child.on('error', (err) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            reject(new Error('无法执行 psql: ' + (err.message || err)));
        });
        child.on('close', (code) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            if (code === 0) {
                resolve(stdout.trim());
            } else {
                const msg = (stderr || ('psql 退出码 ' + code)).trim();
                reject(new Error(msg));
            }
        });
        child.stdin.on('error', () => { /* 忽略 EPIPE */ });
        child.stdin.end(String(sql) + '\n');
    });
}

function escapeSql(value) {
    return "'" + String(value == null ? '' : value).replace(/\u0000/g, '').replace(/'/g, "''") + "'";
}

// ---------------------------------------------------------------------------
// 用户列表
// ---------------------------------------------------------------------------

let usersCache = { at: 0, list: null };

function readPasswd() {
    return new Promise((resolve, reject) => {
        execFile('getent', ['passwd'], { timeout: 5000, env: psqlEnv() }, (err, stdout) => {
            if (err) reject(err);
            else resolve(String(stdout || ''));
        });
    });
}

function parseUserIds(passwd) {
    const set = new Set();
    for (const line of passwd.split('\n')) {
        const parts = line.split(':');
        if (parts.length < 4) continue;
        const uid = parseInt(parts[2], 10);
        if (!Number.isFinite(uid)) continue;
        if (uid >= 1000 && uid < 60000 && uid !== 65534) set.add(uid);
    }
    return Array.from(set).sort((a, b) => a - b);
}

async function getUsers() {
    const now = Date.now();
    // 30s 内直接复用缓存；getent 短暂失败时也复用上次成功结果，
    // 避免用户列表被瞬时清空成 [1000]，导致可见性重算把真实用户的条目误标 is_deleted。
    if (usersCache.list && now - usersCache.at < 30000) return usersCache.list;

    let list = [];
    const override = process.env.D2L_USERS;
    if (override) {
        list = String(override).split(',').map((s) => parseInt(s.trim(), 10)).filter((n) => Number.isFinite(n) && n > 0);
    }
    if (list.length === 0) {
        try {
            list = parseUserIds(await readPasswd());
        } catch (_e) {
            list = [];
        }
    }
    if (list.length === 0) {
        // getent 本次读不到：保留上次成功的完整列表（如有），否则兜底 uid 1000。
        if (usersCache.list && usersCache.list.length) {
            return usersCache.list;
        }
        list = [1000];
    }
    usersCache = { at: now, list };
    return list;
}

// ---------------------------------------------------------------------------
// 应用中心 app id
// ---------------------------------------------------------------------------

let appIdCache = { at: 0, value: '' };

async function getAppId() {
    const now = Date.now();
    if (appIdCache.value && now - appIdCache.at < 60000) return appIdCache.value;
    try {
        const sql = 'SELECT id FROM app WHERE app_name = ' + escapeSql(APP_NAME) + ' ORDER BY id DESC LIMIT 1;';
        const out = await runPsql('appcenter', sql, 8000);
        const val = String(out || '').trim().split('\n')[0].trim();
        if (/^\d+$/.test(val)) {
            appIdCache = { at: now, value: val };
            return val;
        }
    } catch (_e) { /* ignore */ }
    return appIdCache.value || '';
}

// ---------------------------------------------------------------------------
// 桌面入口列表（本应用 + 其它应用的 Docker 快捷方式）
// ---------------------------------------------------------------------------

function listEntryRowsSql() {
    const app = escapeSql(APP_NAME);
    const dockerLike = escapeSql(APP_NAME + '.docker.%');
    const customLike = escapeSql(APP_NAME + '.custom.%');
    return [
        "SELECT COALESCE(json_agg(x ORDER BY x.id), '[]'::json)::text FROM (",
        '  SELECT e.id, e.app_name AS "appName", e.source, e.service_name AS service, e.title, e.icon, e.open_type AS "openType", e.url,',
        '    COALESCE((SELECT json_agg(json_build_object(\'uid\', u.uid, \'deleted\', u.is_deleted))',
        '      FROM user_desktop_entry u',
        "      WHERE u.app_name = e.app_name AND u.service_name = e.service_name), '[]'::json) AS ude",
        '  FROM entry e',
        "  WHERE e.source = 'trim.app-center'",
        '    AND (',
        '      (e.app_name = ' + app + ' AND (e.service_name LIKE ' + dockerLike + ' OR e.service_name LIKE ' + customLike + '))',
        '      OR (e.app_name <> ' + app + " AND e.service_name LIKE '%.docker.%')",
        '    )',
        '  ORDER BY e.id',
        ') x;',
    ].join('\n');
}

async function listEntryRows() {
    const out = await runPsql('trim_sac', listEntryRowsSql(), 15000);
    if (!out) return [];
    try {
        const parsed = JSON.parse(out);
        return Array.isArray(parsed) ? parsed : [];
    } catch (_e) {
        return [];
    }
}

// “孤儿”桌面条目：user_desktop_entry 里仍有本应用快捷方式的可见性行，
// 但 entry 表中对应行已丢失（飞牛卸载器/升级流程清理 entry 所致）。
// 这些就是“偶发丢失”的快捷方式——桌面需要 entry 行才能渲染，行没了图标就消失。
function listOrphanRowsSql() {
    const app = escapeSql(APP_NAME);
    // LIKE 参数要整体作为字符串字面量传给 escapeSql（它会自带引号），不能自己再包一层引号。
    const dockerLike = escapeSql(APP_NAME + '.docker.%');
    const customLike = escapeSql(APP_NAME + '.custom.%');
    return [
        "SELECT COALESCE(json_agg(x ORDER BY x.service), '[]'::json)::text FROM (",
        '  SELECT u.service_name AS service,',
        "    COALESCE((SELECT json_agg(json_build_object('uid', v.uid, 'deleted', v.is_deleted))",
        '      FROM user_desktop_entry v',
        '      WHERE v.app_name = u.app_name AND v.service_name = u.service_name), \'[]\'::json) AS ude',
        '  FROM user_desktop_entry u',
        '  WHERE u.app_name = ' + app,
        '    AND (u.service_name LIKE ' + dockerLike + ' OR u.service_name LIKE ' + customLike + ')',
        '    AND NOT EXISTS (',
        '      SELECT 1 FROM entry e',
        "      WHERE e.source = 'trim.app-center' AND e.app_name = u.app_name AND e.service_name = u.service_name)",
        '  GROUP BY u.app_name, u.service_name',
        ') x;',
    ].join('\n');
}

async function listOrphanRows() {
    const out = await runPsql('trim_sac', listOrphanRowsSql(), 15000);
    if (!out) return [];
    try {
        const parsed = JSON.parse(out);
        return Array.isArray(parsed) ? parsed : [];
    } catch (_e) {
        return [];
    }
}

module.exports = { runPsql, escapeSql, getUsers, getAppId, listEntryRows, listOrphanRows };
