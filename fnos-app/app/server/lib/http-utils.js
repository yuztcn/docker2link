'use strict';

// HTTP 请求/响应辅助：解析请求主机、发送 JSON、读取 JSON 请求体。

const { AppError } = require('./errors');

function reqHost(req) {
    let h = String(req.headers['x-forwarded-host'] || req.headers['host'] || '').split(',')[0].trim();
    if (!h) return '';
    if (h[0] === '[') {
        const end = h.indexOf(']');
        return end > 0 ? h.slice(1, end) : h;
    }
    // 去掉端口
    const idx = h.lastIndexOf(':');
    if (idx > 0 && h.indexOf(':') === idx && /^\d+$/.test(h.slice(idx + 1))) h = h.slice(0, idx);
    return h;
}

function sendJson(res, status, obj) {
    const body = Buffer.from(JSON.stringify(obj), 'utf8');
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': body.length,
        'Cache-Control': 'no-store',
    });
    res.end(body);
}

function readJsonBody(req, limit) {
    return new Promise((resolve, reject) => {
        const max = limit || 1024 * 1024;
        const chunks = [];
        let len = 0;
        let failed = false;
        req.on('data', (d) => {
            if (failed) return;
            len += d.length;
            if (len > max) {
                failed = true;
                reject(new AppError('请求内容过大', 413));
                return;
            }
            chunks.push(d);
        });
        req.on('end', () => {
            if (failed) return;
            if (chunks.length === 0) {
                resolve({});
                return;
            }
            try {
                const text = Buffer.concat(chunks).toString('utf8');
                const val = JSON.parse(text || '{}');
                resolve(val && typeof val === 'object' && !Array.isArray(val) ? val : {});
            } catch (_e) {
                reject(new AppError('请求数据格式不正确', 400));
            }
        });
        req.on('error', (err) => {
            if (failed) return;
            failed = true;
            reject(err);
        });
    });
}

module.exports = { reqHost, sendJson, readJsonBody };
