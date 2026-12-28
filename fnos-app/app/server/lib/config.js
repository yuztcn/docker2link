'use strict';

// 应用运行配置：集中读取环境变量，供服务端各模块共享。

const path = require('path');

const APP_NAME = process.env.D2L_APPNAME || 'docker2link';
const VERSION = process.env.D2L_VERSION || '1.0.10';
const APPDEST = process.env.D2L_APPDEST || '/var/apps/docker2link/target';
const PKGVAR = process.env.D2L_PKGVAR || '/var/apps/docker2link/var';

const UI_DIR = process.env.D2L_UI || path.join(APPDEST, 'ui');
const SOCKET_PATH = process.env.D2L_SOCKET || path.join(APPDEST, 'app.sock');
const DATA_DIR = process.env.D2L_DATA || path.join(PKGVAR, 'data');

const GATEWAY_PREFIX = '/app/' + APP_NAME;
const LEGACY_PREFIX = '/app/docker2link';
// 原样保留环境变量值（调用方自行 trim / 兜底），与原实现保持一致。
const PUBLIC_HOST = process.env.D2L_PUBLIC_HOST || '';

module.exports = {
    APP_NAME,
    VERSION,
    APPDEST,
    PKGVAR,
    UI_DIR,
    SOCKET_PATH,
    DATA_DIR,
    GATEWAY_PREFIX,
    LEGACY_PREFIX,
    PUBLIC_HOST,
};
