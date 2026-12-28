'use strict';

// 静态资源服务：前端页面、脚本模块、样式、图片与 SPA 深链接回落。

const fs = require('fs');
const path = require('path');
const { UI_DIR, VERSION } = require('./config');

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.json': 'application/json; charset=utf-8',
};

function sendText(res, status, text, contentType) {
    const body = Buffer.from(text, 'utf8');
    res.writeHead(status, {
        'Content-Type': contentType || 'text/plain; charset=utf-8',
        'Content-Length': body.length,
    });
    res.end(body);
}

function sendFile(res, method, file, cacheControl) {
    const buf = fs.readFileSync(file);
    res.writeHead(200, {
        'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
        'Content-Length': buf.length,
        'Cache-Control': cacheControl,
    });
    res.end(method === 'HEAD' ? undefined : buf);
}

function serveIndex(res, method) {
    let html;
    try {
        html = fs.readFileSync(path.join(UI_DIR, 'index.html'), 'utf8');
    } catch (err) {
        sendText(res, 500, 'index.html not found');
        return;
    }
    html = html.replace(/__V__/g, VERSION);
    const body = Buffer.from(html, 'utf8');
    res.writeHead(200, {
        'Content-Type': MIME['.html'],
        'Content-Length': body.length,
        'Cache-Control': 'no-store',
    });
    res.end(method === 'HEAD' ? undefined : body);
}

// 允许直接访问的前端脚本/样式：/app.js、/style.css 与 /js/<name>.js。
function isAppAsset(pathname) {
    return pathname === '/app.js' ||
        pathname === '/style.css' ||
        /^\/js\/[A-Za-z0-9._-]+\.js$/.test(pathname);
}

function serveStatic(req, res, pathname, method) {
    if (method !== 'GET' && method !== 'HEAD') {
        sendText(res, 405, 'method not allowed');
        return;
    }
    if (pathname === '/' || pathname === '/index.html') {
        serveIndex(res, method);
        return;
    }
    if (isAppAsset(pathname)) {
        const file = path.join(UI_DIR, pathname.slice(1));
        try {
            sendFile(res, method, file, 'no-store');
        } catch (_e) {
            sendText(res, 404, 'not found');
        }
        return;
    }
    if (/^\/images\/[A-Za-z0-9._-]+$/.test(pathname)) {
        const file = path.join(UI_DIR, 'images', pathname.slice('/images/'.length));
        try {
            // 图标/二维码等图片使用 no-cache，避免同 URL 替换图片后浏览器长期使用旧缓存
            sendFile(res, method, file, 'no-cache');
        } catch (_e) {
            sendText(res, 404, 'not found');
        }
        return;
    }
    if (pathname === '/favicon.ico') {
        try {
            const buf = fs.readFileSync(path.join(UI_DIR, 'images', 'icon_64.png'));
            res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': buf.length, 'Cache-Control': 'no-cache' });
            res.end(method === 'HEAD' ? undefined : buf);
            return;
        } catch (_e) { /* fallthrough */ }
    }
    // 浏览器导航的深链接回落到 SPA 入口
    const accept = String(req.headers.accept || '');
    if (accept.indexOf('text/html') >= 0 && pathname.indexOf('.') < 0) {
        serveIndex(res, method);
        return;
    }
    sendText(res, 404, 'not found');
}

module.exports = { serveIndex, serveStatic };
