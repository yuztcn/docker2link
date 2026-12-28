'use strict';

// 纯 JS 生成快捷方式图标（不依赖任何第三方库）：
//   256x256 圆角渐变方块 + 白色首字母（ASCII）或应用网格图形（中文等）
//   再按 4x4 面积平均缩小得到 64x64，输出 PNG。

const zlib = require('zlib');

const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) {
            c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        }
        table[n] = c >>> 0;
    }
    return table;
})();

function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
        c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, 'ascii');
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
    const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8;  // bit depth
    ihdr[9] = 6;  // color type RGBA
    ihdr[10] = 0;
    ihdr[11] = 0;
    ihdr[12] = 0;
    const stride = width * 4;
    const raw = Buffer.alloc((stride + 1) * height);
    for (let y = 0; y < height; y++) {
        raw[y * (stride + 1)] = 0;
        rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
    }
    const idat = zlib.deflateSync(raw, { level: 9 });
    return Buffer.concat([
        sig,
        pngChunk('IHDR', ihdr),
        pngChunk('IDAT', idat),
        pngChunk('IEND', Buffer.alloc(0)),
    ]);
}

const PALETTE = [
    ['#2563eb', '#3b82f6'],
    ['#059669', '#10b981'],
    ['#7c3aed', '#a855f7'],
    ['#ea580c', '#fb923c'],
    ['#e11d48', '#fb7185'],
    ['#0891b2', '#22d3ee'],
    ['#4f46e5', '#818cf8'],
    ['#16a34a', '#4ade80'],
    ['#d97706', '#fbbf24'],
    ['#db2777', '#f472b6'],
];

function hexToRgb(hex) {
    const v = parseInt(hex.slice(1), 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function hashString(s) {
    let h = 5381;
    for (let i = 0; i < s.length; i++) {
        h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    }
    return h;
}

const FONT = {
    '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
    '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
    '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
    '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
    '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
    '5': ['11111', '10000', '10000', '11110', '00001', '00001', '11110'],
    '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
    '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
    '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
    '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
    'A': ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
    'B': ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
    'C': ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
    'D': ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
    'E': ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
    'F': ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
    'G': ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
    'H': ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
    'I': ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
    'J': ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
    'K': ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
    'L': ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
    'M': ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
    'N': ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
    'O': ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
    'P': ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
    'Q': ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
    'R': ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
    'S': ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
    'T': ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
    'U': ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
    'V': ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
    'W': ['10001', '10001', '10001', '10101', '10101', '10101', '01010'],
    'X': ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
    'Y': ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
    'Z': ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
};

function pickLetter(title) {
    const s = String(title || '').trim();
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (/[A-Za-z0-9]/.test(ch)) return ch.toUpperCase();
        if (/[\u4e00-\u9fff]/.test(ch)) return null;
    }
    return null;
}

function setPixel(buf, size, x, y, r, g, b, a) {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 4;
    buf[i] = r; buf[i + 1] = g; buf[i + 2] = b; buf[i + 3] = a;
}

function fillWhiteRect(buf, size, x, y, w, h) {
    for (let yy = y; yy < y + h; yy++) {
        for (let xx = x; xx < x + w; xx++) {
            setPixel(buf, size, xx, yy, 255, 255, 255, 255);
        }
    }
}

function fillWhiteRoundRect(buf, size, x, y, w, h, radius) {
    for (let yy = y; yy < y + h; yy++) {
        for (let xx = x; xx < x + w; xx++) {
            const dx = Math.max(x + radius - xx - 0.5, 0, xx + 0.5 - (x + w - radius));
            const dy = Math.max(y + radius - yy - 0.5, 0, yy + 0.5 - (y + h - radius));
            if (dx * dx + dy * dy <= radius * radius) {
                setPixel(buf, size, xx, yy, 255, 255, 255, 255);
            }
        }
    }
}

function renderTile256(slug, title, paletteIndex) {
    const S = 256;
    const buf = Buffer.alloc(S * S * 4);
    const idx = Number.isInteger(paletteIndex) ? paletteIndex : hashString(String(slug || title || 'app')) % PALETTE.length;
    const [c1, c2] = PALETTE[((idx % PALETTE.length) + PALETTE.length) % PALETTE.length];
    const rgb1 = hexToRgb(c1);
    const rgb2 = hexToRgb(c2);
    const radius = 58;
    const half = S / 2;
    const inner = half - radius;

    for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
            const cx = Math.abs(x + 0.5 - half);
            const cy = Math.abs(y + 0.5 - half);
            const qx = Math.max(cx - inner, 0);
            const qy = Math.max(cy - inner, 0);
            const dist = Math.sqrt(qx * qx + qy * qy) - radius;
            const alpha = Math.max(0, Math.min(1, 0.5 - dist));
            if (alpha <= 0) continue;
            const t = (x * 0.35 + y * 0.65) / S;
            const r = Math.round(rgb1[0] + (rgb2[0] - rgb1[0]) * t);
            const g = Math.round(rgb1[1] + (rgb2[1] - rgb1[1]) * t);
            const b = Math.round(rgb1[2] + (rgb2[2] - rgb1[2]) * t);
            const i = (y * S + x) * 4;
            buf[i] = r; buf[i + 1] = g; buf[i + 2] = b; buf[i + 3] = Math.round(alpha * 255);
        }
    }

    const letter = pickLetter(title);
    if (letter && FONT[letter]) {
        const cell = 14;
        const gap = 1;
        const gw = 5 * cell;
        const gh = 7 * cell;
        const x0 = Math.round((S - gw) / 2);
        const y0 = Math.round((S - gh) / 2);
        const rows = FONT[letter];
        for (let ry = 0; ry < 7; ry++) {
            for (let rx = 0; rx < 5; rx++) {
                if (rows[ry][rx] === '1') {
                    fillWhiteRect(buf, S, x0 + rx * cell, y0 + ry * cell, cell - gap, cell - gap);
                }
            }
        }
    } else {
        // 中文等：2x2 白色圆角网格，代表“桌面应用”图形
        const cell = 46;
        const gap = 14;
        const total = cell * 2 + gap;
        const x0 = Math.round((S - total) / 2);
        const y0 = Math.round((S - total) / 2);
        for (let gy = 0; gy < 2; gy++) {
            for (let gx = 0; gx < 2; gx++) {
                fillWhiteRoundRect(buf, S, x0 + gx * (cell + gap), y0 + gy * (cell + gap), cell, cell, 12);
            }
        }
    }
    return buf;
}

function downscale4(buf256) {
    const S = 256;
    const D = 64;
    const out = Buffer.alloc(D * D * 4);
    for (let y = 0; y < D; y++) {
        for (let x = 0; x < D; x++) {
            let sr = 0, sg = 0, sb = 0, sa = 0;
            for (let dy = 0; dy < 4; dy++) {
                for (let dx = 0; dx < 4; dx++) {
                    const i = ((y * 4 + dy) * S + (x * 4 + dx)) * 4;
                    const a = buf256[i + 3];
                    sr += buf256[i] * a;
                    sg += buf256[i + 1] * a;
                    sb += buf256[i + 2] * a;
                    sa += a;
                }
            }
            const o = (y * D + x) * 4;
            if (sa > 0) {
                out[o] = Math.round(sr / sa);
                out[o + 1] = Math.round(sg / sa);
                out[o + 2] = Math.round(sb / sa);
                out[o + 3] = Math.round(sa / 16);
            }
        }
    }
    return out;
}

function makeTile(slug, title, paletteIndex) {
    const buf256 = renderTile256(slug, title, paletteIndex);
    const buf64 = downscale4(buf256);
    return {
        png256: encodePng(256, 256, buf256),
        png64: encodePng(64, 64, buf64),
    };
}

module.exports = { makeTile, encodePng, crc32 };
