'use strict';

// 飞牛桌面数据库（trim_sac）SQL 构造与事务执行。

const { APP_NAME } = require('../config');
const db = require('../db');
const icons = require('../icons');
const { SERVICE_SOURCE } = require('./fields');

function q(value) {
    return db.escapeSql(value);
}

function iconPathFor(slug) {
    return '/app-center-static/serviceicon/' + APP_NAME + '/ui/images/dk-' + icons.safeSlug(slug) + '_{0}.png';
}

function entryUrlObj(parts) {
    const urlObj = {};
    if (parts.host) urlObj.host = parts.host;
    urlObj.protocol = parts.protocol || 'http';
    urlObj.port = String(parts.port || '');
    urlObj.path = parts.path || '/';
    return urlObj;
}

function sqlUpsertEntry(service, title, iconSlug, openType, parts, appId) {
    const urlObj = entryUrlObj(parts);
    const icon = iconPathFor(iconSlug);
    return [
        'INSERT INTO entry (source, app_name, service_name, app_id, app_type, title, "desc", icon, open_type,',
        '  gateway_socket, gateway_prefix, url, full_url, fn_connect_allow_proxy, is_admin, is_display, display_order,',
        '  status, file, state, micro_app, native_app, install_time, update_time, created_at, updated_at, feature, app_source)',
        'VALUES (' + q(SERVICE_SOURCE) + ', ' + q(APP_NAME) + ', ' + q(service) + ', ' + q(appId) + ", 'installed',",
        '  ' + q(JSON.stringify(title)) + ', \'""\', ' + q(icon) + ', ' + q(openType) + ", '', '',",
        '  ' + q(JSON.stringify(urlObj)) + ", '', 0, false, true, 0, NULL, '[]', 'running', false, false,",
        '  now(), now(), now(), now(), \'{}\', \'thirdparty\')',
        'ON CONFLICT (source, app_name, service_name) DO UPDATE SET',
        "  app_id = COALESCE(NULLIF(EXCLUDED.app_id, ''), entry.app_id),",
        '  title = EXCLUDED.title, icon = EXCLUDED.icon, url = EXCLUDED.url, open_type = EXCLUDED.open_type,',
        "  is_display = true, state = 'running', update_time = now(), updated_at = now();",
    ].join('\n');
}

// 更新其它应用（例如 cowbutler）已存在的桌面入口，不改变其 app_name 归属。
function sqlUpdateExternalEntry(appName, service, title, parts, openType, iconOverride) {
    const sets = [
        'title = ' + q(JSON.stringify(title)),
        'url = ' + q(JSON.stringify(entryUrlObj(parts))),
        'open_type = ' + q(openType),
    ];
    if (iconOverride) sets.push('icon = ' + q(iconOverride));
    sets.push('is_display = true', 'update_time = now()', 'updated_at = now()');
    return 'UPDATE entry SET ' + sets.join(', ') +
        ' WHERE source = ' + q(SERVICE_SOURCE) + ' AND app_name = ' + q(appName) + ' AND service_name = ' + q(service) + ';';
}

// 把本应用所有条目的 app_id 校准为当前应用中心记录 id。
// 重装/升级后 app id 会变化（README 记录过 118->…->139），桌面按 app_id 归属入口，
// 旧 id 会导致快捷方式在桌面上不显示（表现为“偶发丢失”）。该 UPDATE 幂等且仅在
// app_id 不一致时命中，已正确时不产生任何改动。
function sqlSyncAppId(appId) {
    if (!appId) return '';
    return 'UPDATE entry SET app_id = ' + q(appId) +
        ', update_time = now(), updated_at = now() ' +
        'WHERE source = ' + q(SERVICE_SOURCE) + ' AND app_name = ' + q(APP_NAME) +
        ' AND app_id IS DISTINCT FROM ' + q(appId) + ';';
}

// 为 scope 内的用户恢复/插入桌面条目，并把不在 scope 内的其他用户的条目标记为已删除。
function sqlSetScope(service, scope, allUsersList, appName) {
    const owner = appName || APP_NAME;
    const stmts = [];
    for (const uid of scope) {
        stmts.push(
            'UPDATE user_desktop_entry SET is_deleted = false, updated_at = now() ' +
            'WHERE app_name = ' + q(owner) + ' AND service_name = ' + q(service) + ' AND uid = ' + Number(uid) + ' AND is_deleted = true;'
        );
        stmts.push(
            'INSERT INTO user_desktop_entry (uid, parent_id, item_type, app_name, service_name, entry_id, name, folder_path, sort, is_deleted, created_at, updated_at) ' +
            'SELECT ' + Number(uid) + ", 0, 'entry', " + q(owner) + ', ' + q(service) + ", NULL, '', '', " +
            'COALESCE((SELECT MAX(sort) FROM user_desktop_entry WHERE uid = ' + Number(uid) + '), 0) + 10, false, now(), now() ' +
            'WHERE NOT EXISTS (SELECT 1 FROM user_desktop_entry WHERE uid = ' + Number(uid) + ' AND app_name = ' + q(owner) + ' AND service_name = ' + q(service) + ');'
        );
    }
    const others = (allUsersList || []).map(Number).filter((uid) => scope.indexOf(uid) < 0);
    if (others.length > 0) {
        stmts.push(
            'UPDATE user_desktop_entry SET is_deleted = true, updated_at = now() ' +
            'WHERE app_name = ' + q(owner) + ' AND service_name = ' + q(service) + ' AND is_deleted = false ' +
            'AND uid IN (' + others.join(', ') + ');'
        );
    }
    return stmts.join('\n');
}

function sqlHide(service, scope, appName) {
    const uids = scope.map(Number).join(', ');
    return 'UPDATE user_desktop_entry SET is_deleted = true, updated_at = now() ' +
        'WHERE app_name = ' + q(appName || APP_NAME) + ' AND service_name = ' + q(service) +
        ' AND is_deleted = false AND uid IN (' + uids + ');';
}

// 其它应用创建的快捷方式：只维护当前用户自己的桌面条目，不改动其他用户已有的可见状态
// （避免把其它应用原本对某些用户隐藏的条目重新显示出来）。
function sqlExternalScope(service, ctxUid, allUsers, allUsersList, appName) {
    const owner = appName || APP_NAME;
    const uid = Number(ctxUid);
    const stmts = [
        'UPDATE user_desktop_entry SET is_deleted = false, updated_at = now() ' +
        'WHERE app_name = ' + q(owner) + ' AND service_name = ' + q(service) + ' AND uid = ' + uid + ' AND is_deleted = true;',
        'INSERT INTO user_desktop_entry (uid, parent_id, item_type, app_name, service_name, entry_id, name, folder_path, sort, is_deleted, created_at, updated_at) ' +
        'SELECT ' + uid + ", 0, 'entry', " + q(owner) + ', ' + q(service) + ", NULL, '', '', " +
        'COALESCE((SELECT MAX(sort) FROM user_desktop_entry WHERE uid = ' + uid + '), 0) + 10, false, now(), now() ' +
        'WHERE NOT EXISTS (SELECT 1 FROM user_desktop_entry WHERE uid = ' + uid + ' AND app_name = ' + q(owner) + ' AND service_name = ' + q(service) + ');',
    ];
    if (!allUsers) {
        const others = (allUsersList || []).map(Number).filter((n) => n !== uid);
        if (others.length > 0) {
            stmts.push(
                'UPDATE user_desktop_entry SET is_deleted = true, updated_at = now() ' +
                'WHERE app_name = ' + q(owner) + ' AND service_name = ' + q(service) + ' AND is_deleted = false ' +
                'AND uid IN (' + others.join(', ') + ');'
            );
        }
    }
    return stmts.join('\n');
}

async function runTx(statements) {
    const sql = 'BEGIN;\n' + statements.join('\n') + '\nCOMMIT;';
    await db.runPsql('trim_sac', sql, 15000);
}

module.exports = {
    q,
    iconPathFor,
    entryUrlObj,
    sqlUpsertEntry,
    sqlUpdateExternalEntry,
    sqlSyncAppId,
    sqlSetScope,
    sqlHide,
    sqlExternalScope,
    runTx,
};
