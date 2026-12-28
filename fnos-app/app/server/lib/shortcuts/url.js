'use strict';

// 地址解析与展示：用户输入地址 -> 桌面入口字段；入口字段 -> 界面展示地址。

const { PUBLIC_HOST } = require('../config');
const { AppError } = require('../errors');
const { normalizePath } = require('./fields');

function sameHost(a, b) {
    const norm = (h) => String(h || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/^::ffff:/, '');
    return norm(a) !== '' && norm(a) === norm(b);
}

// 保存快捷方式时提取站点图标的抓取地址列表：
//   - Docker 容器端口映射在宿主机上，优先走本机回环地址（NAS 本机访问 LAN IP 可能不通）
//   - 自定义网址先访问用户填写的地址，失败再回退本机回环
function iconFetchUrls(parsed, kind, ctxHost) {
    if (!parsed || parsed.protocol !== 'http' || !parsed.port) return [];
    const pathPart = parsed.path || '/';
    const loop = 'http://127.0.0.1:' + parsed.port + pathPart;
    const host = String(parsed.host || '');
    const isLocalHost = !host || host === '127.0.0.1' || host === 'localhost' || host === ctxHost;
    if (kind === 'docker' || isLocalHost) {
        const urls = [loop];
        if (host && !isLocalHost) urls.push('http://' + host + ':' + parsed.port + pathPart);
        return urls;
    }
    return ['http://' + host + ':' + parsed.port + pathPart, loop];
}

// 解析用户填写的地址：拆成桌面入口需要的 {protocol, port, path}（必要时带 host）。
function parseUserUrl(rawUrl, reqHost) {
    let s = String(rawUrl == null ? '' : rawUrl).trim();
    if (!s) throw new AppError('请填写图标地址', 400);
    if (s.length > 800) throw new AppError('地址过长（最多 800 个字符）', 400);
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(s)) s = 'http://' + s;
    let u;
    try {
        u = new URL(s);
    } catch (_e) {
        throw new AppError('地址格式不正确，请填写形如 http://192.168.1.2:8080/ 的地址', 400);
    }
    const protocol = u.protocol.replace(/:$/, '').toLowerCase();
    if (protocol !== 'http' && protocol !== 'https') {
        throw new AppError('地址只支持 http:// 或 https://', 400);
    }
    if (!u.hostname) throw new AppError('地址格式不正确', 400);
    const port = u.port || (protocol === 'https' ? '443' : '80');
    const portNum = parseInt(port, 10);
    if (!Number.isFinite(portNum) || portNum < 1 || portNum > 65535) {
        throw new AppError('地址中的端口不正确', 400);
    }
    const p = (u.pathname || '/') + (u.search || '');
    const pathValue = normalizePath(p || '/');
    if (pathValue.length > 600) throw new AppError('地址过长', 400);
    const effectiveReqHost = (PUBLIC_HOST || reqHost || '').trim();
    const hostForEntry = (!effectiveReqHost || sameHost(u.hostname, effectiveReqHost) || sameHost(u.hostname, 'localhost') || sameHost(u.hostname, '127.0.0.1')) ? '' : u.hostname;
    return {
        protocol,
        port: String(portNum),
        path: pathValue,
        host: hostForEntry,
        fullUrl: `${protocol}://${u.hostname}${u.port ? ':' + u.port : ''}${u.pathname || '/'}${u.search || ''}`,
    };
}

function buildDisplayUrl(parts, reqHost) {
    const proto = parts.protocol || 'http';
    const host = parts.host || (PUBLIC_HOST || reqHost || '127.0.0.1').trim();
    const port = parts.port ? String(parts.port) : '';
    const pth = parts.path || '/';
    const isDefault = (proto === 'http' && port === '80') || (proto === 'https' && port === '443');
    let authority = host;
    if (authority.indexOf(':') >= 0 && authority[0] !== '[') authority = '[' + authority + ']';
    return proto + '://' + authority + (port && !isDefault ? ':' + port : '') + (pth[0] === '/' ? pth : '/' + pth);
}

module.exports = {
    sameHost,
    iconFetchUrls,
    parseUserUrl,
    buildDisplayUrl,
};
