'use strict';

// 站点图标提取：解析 HTML 图标引用，通过 HTTP（仅同源 http）抓取并解码为 PNG。

const http = require('http');
const { decodeAnyImage, decodeDataUrl } = require('./codec');

// ---------------------------------------------------------------------------
// HTML 图标引用解析
// ---------------------------------------------------------------------------

function decodeHtmlEntities(s) {
    return String(s == null ? '' : s)
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#0*39;|&apos;/gi, "'")
        .replace(/&#x0*27;/gi, "'");
}

function parseTagAttrs(tag) {
    const attrs = {};
    const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
    let m;
    while ((m = re.exec(tag))) {
        attrs[m[1].toLowerCase()] = decodeHtmlEntities(m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : m[4]));
    }
    return attrs;
}

function iconSizeScore(sizes, rel) {
    let score = 0;
    const s = String(sizes || '').toLowerCase();
    const m = /(\d+)\s*x\s*(\d+)/.exec(s);
    if (m) score = Math.max(score, Math.min(512, parseInt(m[1], 10) || 0));
    if (/apple-touch-icon/.test(rel)) score = Math.max(score, 180);
    if (s.indexOf('any') >= 0) score = Math.max(score, 256);
    return score;
}

function parseIconHints(html, baseUrl) {
    const out = { candidates: [], manifests: [] };
    if (!html) return out;
    let base = baseUrl;
    const baseTag = /<base\b[^>]*>/i.exec(html);
    if (baseTag) {
        const ba = parseTagAttrs(baseTag[0]);
        if (ba.href) {
            try { base = new URL(ba.href, baseUrl).toString(); } catch (_e) { /* ignore */ }
        }
    }
    const tags = html.match(/<(?:link|meta)\b[^>]*>/gi) || [];
    for (const raw of tags) {
        const attrs = parseTagAttrs(raw);
        if (/^<meta\b/i.test(raw)) {
            if (String(attrs.name || '').toLowerCase() === 'msapplication-tileimage' && attrs.content) {
                out.candidates.push({ href: attrs.content, score: 150, type: '' });
            }
            continue;
        }
        const rels = String(attrs.rel || '').toLowerCase().split(/\s+/).filter(Boolean);
        if (rels.indexOf('manifest') >= 0) {
            if (attrs.href) out.manifests.push(attrs.href);
            continue;
        }
        const isIcon = rels.indexOf('icon') >= 0 ||
            rels.indexOf('apple-touch-icon') >= 0 ||
            rels.indexOf('apple-touch-icon-precomposed') >= 0;
        if (!isIcon || !attrs.href) continue;
        let score = iconSizeScore(attrs.sizes, rels.join(' '));
        if (!score) score = rels.indexOf('apple-touch-icon') >= 0 ? 160 : 64;
        out.candidates.push({ href: attrs.href, score, type: String(attrs.type || '').toLowerCase() });
    }
    out.candidates.sort((a, b) => b.score - a.score);
    return out;
}

function resolveCandidateUrl(href, baseUrl) {
    const s = String(href || '').trim();
    if (!s) return '';
    if (/^data:/i.test(s)) return s;
    try {
        const u = new URL(s, baseUrl);
        return (u.protocol === 'http:') ? u.toString() : '';
    } catch (_e) {
        return '';
    }
}

function sameOrigin(a, b) {
    try {
        return new URL(a).origin === new URL(b).origin;
    } catch (_e) {
        return false;
    }
}

// ---------------------------------------------------------------------------
// HTTP 抓取与图标提取
// ---------------------------------------------------------------------------

function httpGetBuffer(targetUrl, timeoutMs, maxBytes, redirects) {
    return new Promise((resolve) => {
        let target;
        try {
            target = new URL(targetUrl);
        } catch (_e) {
            resolve(null);
            return;
        }
        if (target.protocol !== 'http:') {
            resolve(null);
            return;
        }
        let settled = false;
        const finish = (val) => {
            if (settled) return;
            settled = true;
            resolve(val);
        };
        let req;
        try {
            req = http.get(
                {
                    host: target.hostname,
                    port: target.port || 80,
                    path: target.pathname + (target.search || ''),
                    timeout: timeoutMs || 1500,
                    headers: {
                        'User-Agent': 'Mozilla/5.0 (docker2link icon fetcher)',
                        Accept: 'image/png,image/x-icon,image/gif,image/webp,image/svg+xml,text/html,application/json,*/*;q=0.8',
                        'Accept-Encoding': 'identity',
                        Connection: 'close',
                    },
                },
                (res) => {
                    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                        res.resume();
                        if ((redirects || 0) >= 2) { finish(null); return; }
                        let next;
                        try {
                            next = new URL(res.headers.location, target).toString();
                        } catch (_e) {
                            finish(null);
                            return;
                        }
                        if (!sameOrigin(next, targetUrl)) { finish(null); return; }
                        finish(httpGetBuffer(next, timeoutMs, maxBytes, (redirects || 0) + 1));
                        return;
                    }
                    if (res.statusCode !== 200) {
                        res.resume();
                        finish(null);
                        return;
                    }
                    const chunks = [];
                    let len = 0;
                    res.on('data', (d) => {
                        len += d.length;
                        if (len > (maxBytes || 512 * 1024)) {
                            try { req.destroy(); } catch (_e) { /* ignore */ }
                            finish(null);
                            return;
                        }
                        chunks.push(d);
                    });
                    res.on('end', () => finish({ buf: Buffer.concat(chunks), contentType: String(res.headers['content-type'] || '') }));
                    res.on('error', () => finish(null));
                }
            );
        } catch (_e) {
            finish(null);
            return;
        }
        req.on('timeout', () => {
            try { req.destroy(); } catch (_e) { /* ignore */ }
            finish(null);
        });
        req.on('error', () => finish(null));
    });
}

// 从站点的 HTML 图标引用 + /favicon.ico 提取图标，返回 PNG Buffer 或 null。
async function fetchFavicon(originUrl, timeoutMs) {
    let origin;
    try {
        origin = new URL(originUrl);
    } catch (_e) {
        return null;
    }
    if (origin.protocol !== 'http:') return null;
    const base = origin.origin + '/';
    const pageUrl = /^http:\/\//i.test(String(originUrl || '')) ? String(originUrl) : base;
    const t = timeoutMs || 1500;
    const tryUrl = async (url) => {
        const r = await httpGetBuffer(url, t, 512 * 1024, 0);
        if (!r || !r.buf) return null;
        return decodeAnyImage(r.buf);
    };

    let html = '';
    const page = await httpGetBuffer(pageUrl, t, 384 * 1024, 0);
    if (page && page.buf && page.buf.length) {
        const ct = page.contentType.toLowerCase();
        if (!ct || ct.indexOf('html') >= 0 || ct.indexOf('xml') >= 0 ||
            /^\s*<(!doctype|html|head|body|link|meta)/i.test(page.buf.subarray(0, 64).toString('utf8'))) {
            html = page.buf.toString('utf8');
        }
    }
    const hints = parseIconHints(html, pageUrl);

    // 1) HTML 内嵌的 data: 图标（无需网络请求）
    for (const c of hints.candidates) {
        if (/^data:/i.test(c.href)) {
            const png = decodeDataUrl(c.href);
            if (png) return png;
        }
    }

    // 2) 外链图标（同源、跳过 SVG）
    const netCandidates = [];
    for (const c of hints.candidates) {
        if (/^data:/i.test(c.href)) continue;
        const url = resolveCandidateUrl(c.href, base);
        if (!url || !sameOrigin(url, base)) continue;
        if (c.type.indexOf('svg') >= 0 || /\.svg(\?|#|$)/i.test(c.href)) continue;
        netCandidates.push({ url, score: c.score });
    }
    netCandidates.sort((a, b) => b.score - a.score);
    let attempts = 0;
    for (const c of netCandidates) {
        if (attempts >= 4) break;
        attempts++;
        const png = await tryUrl(c.url);
        if (png) return png;
    }

    // 3) web manifest 中的图标
    for (const mhref of hints.manifests.slice(0, 2)) {
        const murl = resolveCandidateUrl(mhref, base);
        if (!murl || !sameOrigin(murl, base)) continue;
        const mres = await httpGetBuffer(murl, t, 128 * 1024, 0);
        if (!mres || !mres.buf) continue;
        let manifest = null;
        try { manifest = JSON.parse(mres.buf.toString('utf8')); } catch (_e) { manifest = null; }
        if (!manifest || !Array.isArray(manifest.icons)) continue;
        const mIcons = [];
        for (const ic of manifest.icons) {
            if (!ic || !ic.src) continue;
            const src = String(ic.src);
            if (/^data:/i.test(src)) {
                if (/svg/i.test(String(ic.type || ''))) continue;
                const png = decodeDataUrl(src);
                if (png) return png;
                continue;
            }
            if (/svg/i.test(String(ic.type || '')) || /\.svg(\?|#|$)/i.test(src)) continue;
            const u = resolveCandidateUrl(src, murl);
            if (!u || !sameOrigin(u, base)) continue;
            let score = 0;
            const mm = /(\d+)\s*x\s*(\d+)/.exec(String(ic.sizes || ''));
            if (mm) score = parseInt(mm[1], 10) || 0;
            mIcons.push({ url: u, score });
        }
        mIcons.sort((a, b) => b.score - a.score);
        for (const ic of mIcons.slice(0, 2)) {
            if (attempts >= 6) break;
            attempts++;
            const png = await tryUrl(ic.url);
            if (png) return png;
        }
    }

    // 4) 最后回退到 /favicon.ico
    const ico = await tryUrl(base + 'favicon.ico');
    if (ico) return ico;
    return null;
}

// 依次尝试多个抓取地址，返回第一个成功的 PNG Buffer 或 null。
async function fetchFaviconFromAny(originUrls, timeoutMs) {
    let list = [];
    if (Array.isArray(originUrls)) list = originUrls.filter(Boolean);
    else if (originUrls) list = [originUrls];
    for (const u of list) {
        try {
            const png = await fetchFavicon(u, timeoutMs);
            if (png) return png;
        } catch (_e) { /* 尝试下一个地址 */ }
    }
    return null;
}

module.exports = {
    parseIconHints,
    fetchFavicon,
    fetchFaviconFromAny,
};
