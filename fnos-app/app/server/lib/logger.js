'use strict';

// 日志输出：统一时间戳格式。

function nowIso() {
    return new Date().toISOString();
}

function info(msg) {
    console.log('[' + nowIso() + '] ' + msg);
}

function error(tag, err) {
    console.error('[' + nowIso() + '] [' + tag + '] ' + (err && err.stack ? err.stack : err));
}

module.exports = { nowIso, info, error };
