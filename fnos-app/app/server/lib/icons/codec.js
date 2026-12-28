'use strict';

// 图片格式识别与解码（纯 JS）：PNG、ICO（内嵌 PNG / BMP）、GIF 与 data: URL。

const { encodePng } = require('../png');

function decodePngSize(buf) {
    if (!buf || buf.length < 24) return null;
    if (!(buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
          buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a)) return null;
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    if (w < 4 || h < 4 || w > 1024 || h > 1024) return null;
    return { width: w, height: h };
}

// 小图（如 16x16 GIF）用最近邻整数倍放大到 256 画布居中；大图直接编码原尺寸。
function normalizeRgbaToPng(rgba, w, h) {
    const maxDim = Math.max(w, h);
    if (maxDim >= 128) return encodePng(w, h, rgba);
    const S = 256;
    const out = Buffer.alloc(S * S * 4);
    const scale = Math.max(1, Math.min(Math.floor(S / w), Math.floor(S / h)));
    const dw = w * scale;
    const dh = h * scale;
    const ox = Math.floor((S - dw) / 2);
    const oy = Math.floor((S - dh) / 2);
    for (let y = 0; y < dh; y++) {
        const sy = Math.floor(y / scale);
        for (let x = 0; x < dw; x++) {
            const sx = Math.floor(x / scale);
            const si = (sy * w + sx) * 4;
            const di = ((oy + y) * S + ox + x) * 4;
            out[di] = rgba[si];
            out[di + 1] = rgba[si + 1];
            out[di + 2] = rgba[si + 2];
            out[di + 3] = rgba[si + 3];
        }
    }
    return encodePng(S, S, out);
}

// ICO 条目中的 BMP（DIB）位图：支持 1/4/8/24/32 位、无压缩。
function decodeIcoBmp(data) {
    if (!data || data.length < 40) return null;
    const headerSize = data.readUInt32LE(0);
    if (headerSize < 40 || headerSize + 12 > data.length) return null;
    const width = data.readInt32LE(4);
    const rawHeight = data.readInt32LE(8);
    const height = Math.floor(Math.abs(rawHeight) / 2);
    const bitCount = data.readUInt16LE(14);
    const compression = data.readUInt32LE(16);
    if (width < 1 || height < 1 || width > 1024 || height > 1024) return null;
    if (compression !== 0) return null;
    if (bitCount !== 1 && bitCount !== 4 && bitCount !== 8 && bitCount !== 24 && bitCount !== 32) return null;

    let palette = null;
    let palCount = 0;
    if (bitCount <= 8) {
        const colorsUsed = data.readUInt32LE(32);
        palCount = colorsUsed || (1 << bitCount);
        if (palCount > 256) palCount = 256;
        const palOff = headerSize;
        if (palOff + palCount * 4 > data.length) return null;
        palette = data.subarray(palOff, palOff + palCount * 4);
    }
    const xorOff = headerSize + palCount * 4;
    const xorStride = Math.floor((width * bitCount + 31) / 32) * 4;
    if (xorOff + xorStride * height > data.length) return null;
    const maskStride = Math.floor((width + 31) / 32) * 4;
    const maskOff = xorOff + xorStride * height;
    const hasMask = maskOff + maskStride * height <= data.length;

    let anyAlpha = false;
    if (bitCount === 32) {
        for (let y = 0; y < height && !anyAlpha; y++) {
            const row = xorOff + y * xorStride;
            for (let x = 0; x < width; x++) {
                if (data[row + x * 4 + 3] !== 0) { anyAlpha = true; break; }
            }
        }
    }
    const useMask = hasMask && !(bitCount === 32 && anyAlpha);
    const rgba = Buffer.alloc(width * height * 4);
    for (let y = 0; y < height; y++) {
        const srcRow = xorOff + (rawHeight >= 0 ? (height - 1 - y) : y) * xorStride;
        const mRow = maskOff + (rawHeight >= 0 ? (height - 1 - y) : y) * maskStride;
        for (let x = 0; x < width; x++) {
            let r = 0;
            let g = 0;
            let b = 0;
            let a = 255;
            if (bitCount === 32) {
                const i = srcRow + x * 4;
                b = data[i]; g = data[i + 1]; r = data[i + 2];
                if (anyAlpha) a = data[i + 3];
            } else if (bitCount === 24) {
                const i = srcRow + x * 3;
                b = data[i]; g = data[i + 1]; r = data[i + 2];
            } else {
                let idx;
                if (bitCount === 8) idx = data[srcRow + x];
                else if (bitCount === 4) idx = (data[srcRow + (x >> 1)] >> ((x & 1) ? 0 : 4)) & 0x0f;
                else idx = (data[srcRow + (x >> 3)] >> (7 - (x & 7))) & 1;
                if (idx < palCount) {
                    b = palette[idx * 4]; g = palette[idx * 4 + 1]; r = palette[idx * 4 + 2];
                }
            }
            if (useMask) {
                const bit = (data[mRow + (x >> 3)] >> (7 - (x & 7))) & 1;
                if (bit) a = 0;
            }
            const o = (y * width + x) * 4;
            rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = a;
        }
    }
    return normalizeRgbaToPng(rgba, width, height);
}

function decodeIco(buf) {
    if (!buf || buf.length < 6) return null;
    if (!(buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0)) return null;
    const count = buf.readUInt16LE(4);
    let best = null;
    for (let i = 0; i < count; i++) {
        const off = 6 + i * 16;
        if (off + 16 > buf.length) break;
        const entryW = buf[off] === 0 ? 256 : buf[off];
        const entryH = buf[off + 1] === 0 ? 256 : buf[off + 1];
        const size = buf.readUInt32LE(off + 8);
        const dataOff = buf.readUInt32LE(off + 12);
        if (size <= 0 || dataOff + size > buf.length) continue;
        const data = buf.subarray(dataOff, dataOff + size);
        let png = null;
        if (decodePngSize(data)) png = data;
        else png = decodeIcoBmp(data);
        if (png) {
            const area = entryW * entryH;
            if (!best || area > best.area) best = { area, png };
        }
    }
    return best ? best.png : null;
}

function lzwDecodeGif(data, minCodeSize, pixelCount) {
    if (!data || !data.length) return null;
    if (minCodeSize < 2 || minCodeSize > 11) return null;
    const clearCode = 1 << minCodeSize;
    const eoiCode = clearCode + 1;
    let codeSize = minCodeSize + 1;
    let nextCode = eoiCode + 1;
    const prefix = new Int32Array(4096);
    const suffix = new Uint8Array(4096);
    const firstChar = new Uint8Array(4096);
    const stack = new Uint8Array(4096 + 16);
    for (let i = 0; i < clearCode; i++) {
        prefix[i] = -1;
        suffix[i] = i;
        firstChar[i] = i;
    }
    const out = new Uint8Array(pixelCount);
    let outPos = 0;
    let bitBuf = 0;
    let bitCount = 0;
    let dataPos = 0;
    const readCode = () => {
        while (bitCount < codeSize) {
            if (dataPos >= data.length) return eoiCode;
            bitBuf |= data[dataPos++] << bitCount;
            bitCount += 8;
        }
        const code = bitBuf & ((1 << codeSize) - 1);
        bitBuf >>>= codeSize;
        bitCount -= codeSize;
        return code;
    };
    let prev = -1;
    while (outPos < pixelCount) {
        const code = readCode();
        if (code === clearCode) {
            codeSize = minCodeSize + 1;
            nextCode = eoiCode + 1;
            prev = -1;
            continue;
        }
        if (code === eoiCode) break;
        if (prev === -1) {
            if (code >= clearCode) return null;
            out[outPos++] = suffix[code];
            prev = code;
            continue;
        }
        let top = 0;
        let addSuffix;
        if (code === nextCode) {
            stack[top++] = firstChar[prev];
            let p = prev;
            while (p !== -1 && top < stack.length) { stack[top++] = suffix[p]; p = prefix[p]; }
            addSuffix = firstChar[prev];
        } else if (code < nextCode) {
            let p = code;
            while (p !== -1 && top < stack.length) { stack[top++] = suffix[p]; p = prefix[p]; }
            addSuffix = firstChar[code];
        } else {
            return null;
        }
        while (top > 0 && outPos < pixelCount) out[outPos++] = stack[--top];
        if (nextCode < 4096) {
            prefix[nextCode] = prev;
            suffix[nextCode] = addSuffix;
            firstChar[nextCode] = firstChar[prev];
            nextCode++;
            if (nextCode === (1 << codeSize) && codeSize < 12) codeSize++;
        }
        prev = code;
    }
    return out;
}

function interlaceOrder(h) {
    const order = [];
    const starts = [0, 4, 2, 1];
    const steps = [8, 8, 4, 2];
    for (let p = 0; p < 4; p++) {
        for (let y = starts[p]; y < h; y += steps[p]) order.push(y);
    }
    return order;
}

// 解码 GIF 第一帧（支持全局/局部调色板、透明色、隔行扫描、局部帧偏移）。
function decodeGif(buf) {
    if (!buf || buf.length < 14) return null;
    const sig = buf.toString('ascii', 0, 6);
    if (sig !== 'GIF87a' && sig !== 'GIF89a') return null;
    const screenW = buf.readUInt16LE(6);
    const screenH = buf.readUInt16LE(8);
    if (screenW < 1 || screenH < 1 || screenW > 1024 || screenH > 1024) return null;
    const packed = buf[10];
    let pos = 13;
    let gct = null;
    if (packed & 0x80) {
        const n = 1 << ((packed & 7) + 1);
        if (pos + n * 3 > buf.length) return null;
        gct = buf.subarray(pos, pos + n * 3);
        pos += n * 3;
    }
    const readSubBlocks = () => {
        const parts = [];
        let guard = 0;
        while (pos < buf.length && guard++ < 4096) {
            const len = buf[pos++];
            if (len === 0) break;
            if (pos + len > buf.length) { pos = buf.length; break; }
            parts.push(buf.subarray(pos, pos + len));
            pos += len;
        }
        return Buffer.concat(parts);
    };
    let transparentIndex = -1;
    let frame = null;
    while (pos < buf.length && !frame) {
        const b = buf[pos++];
        if (b === 0x3b) break;
        if (b === 0x21) {
            if (pos >= buf.length) break;
            const label = buf[pos++];
            const body = readSubBlocks();
            if (label === 0xf9 && body.length >= 4) {
                const flags = body[0];
                transparentIndex = (flags & 1) ? body[3] : -1;
            }
            continue;
        }
        if (b === 0x2c) {
            if (pos + 9 > buf.length) break;
            const left = buf.readUInt16LE(pos);
            const top = buf.readUInt16LE(pos + 2);
            const fw = buf.readUInt16LE(pos + 4);
            const fh = buf.readUInt16LE(pos + 6);
            const fp = buf[pos + 8];
            pos += 9;
            let lct = null;
            if (fp & 0x80) {
                const n = 1 << ((fp & 7) + 1);
                if (pos + n * 3 > buf.length) break;
                lct = buf.subarray(pos, pos + n * 3);
                pos += n * 3;
            }
            if (pos >= buf.length) break;
            const minCode = buf[pos++];
            const data = readSubBlocks();
            const palette = lct || gct;
            if (!palette || fw < 1 || fh < 1 || fw > 1024 || fh > 1024) break;
            const indices = lzwDecodeGif(data, minCode, fw * fh);
            if (!indices) break;
            frame = {
                left, top, w: fw, h: fh, indices, palette, transparentIndex,
                interlace: !!(fp & 0x40),
            };
            break;
        }
        break;
    }
    if (!frame) return null;
    const rgba = Buffer.alloc(screenW * screenH * 4);
    const order = frame.interlace ? interlaceOrder(frame.h) : null;
    for (let sy = 0; sy < frame.h; sy++) {
        const dy = frame.top + (order ? order[sy] : sy);
        if (dy < 0 || dy >= screenH) continue;
        for (let sx = 0; sx < frame.w; sx++) {
            const dx = frame.left + sx;
            if (dx < 0 || dx >= screenW) continue;
            const idx = frame.indices[sy * frame.w + sx];
            if (frame.transparentIndex >= 0 && idx === frame.transparentIndex) continue;
            if (idx * 3 + 2 >= frame.palette.length) continue;
            const o = (dy * screenW + dx) * 4;
            rgba[o] = frame.palette[idx * 3];
            rgba[o + 1] = frame.palette[idx * 3 + 1];
            rgba[o + 2] = frame.palette[idx * 3 + 2];
            rgba[o + 3] = 255;
        }
    }
    return { width: screenW, height: screenH, rgba };
}

// 把任意受支持的图片字节解码为 PNG；无法解码（如 SVG/JPEG/HTML）返回 null。
function decodeAnyImage(buf) {
    if (!buf || buf.length < 4) return null;
    if (decodePngSize(buf)) return buf;
    if (buf[0] === 0 && buf[1] === 0 && buf[2] === 1 && buf[3] === 0) return decodeIco(buf);
    if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) {
        const g = decodeGif(buf);
        return g ? normalizeRgbaToPng(g.rgba, g.width, g.height) : null;
    }
    return null;
}

function decodeDataUrl(dataUrl) {
    const s = String(dataUrl || '');
    const m = /^data:([^,]*),([\s\S]*)$/i.exec(s);
    if (!m) return null;
    const meta = m[1] || '';
    const mime = String(meta.split(';')[0] || '').trim().toLowerCase();
    if (!/^image\//.test(mime)) return null;
    if (/svg/.test(mime)) return null;
    let buf;
    try {
        buf = /;base64/i.test(meta)
            ? Buffer.from(m[2].replace(/\s+/g, ''), 'base64')
            : Buffer.from(decodeURIComponent(m[2]), 'latin1');
    } catch (_e) {
        return null;
    }
    if (!buf || buf.length > 512 * 1024) return null;
    return decodeAnyImage(buf);
}

module.exports = {
    decodePngSize,
    normalizeRgbaToPng,
    decodeIcoBmp,
    decodeIco,
    decodeGif,
    decodeAnyImage,
    decodeDataUrl,
};
