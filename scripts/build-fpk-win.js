'use strict';
/*
 * docker2link —— Windows 本机 fpk 打包脚本（无需 SSH 到 NAS）
 *
 * 流程：
 *   1. 暂存 fnos-app 到 .build/stage/docker2link；
 *   2. 调用本机 fnpack（默认 C:\fnpack-1.3.4-windows-amd64，或环境变量 FNPACK / --fnpack）校验并打包；
 *   3. Windows 版 fnpack 写出的 Unix 权限为 0666/0777，这里按飞牛规范重新组装 fpk：
 *      目录 0755、cmd/* 0755、其他文件 0644、owner root:root，并更新 manifest 的 checksum = md5(app.tgz)。
 *
 * 用法（在仓库根目录执行）：
 *   node scripts/build-fpk-win.js
 *   node scripts/build-fpk-win.js --fnpack C:\fnpack-1.3.4-windows-amd64
 *   node scripts/build-fpk-win.js --out dist\docker2link-1.0.7-x86.fpk
 * 产物：dist/docker2link-<version>-x86.fpk
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const APP_NAME = 'docker2link';
const SRC_DIR = path.join(ROOT, 'fnos-app');
const STAGE_ROOT = path.join(ROOT, '.build', 'stage');
const STAGE_APP = path.join(STAGE_ROOT, APP_NAME);
const mtime = Math.floor(Date.now() / 1000);

function parseArgs(argv) {
    const out = {};
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--fnpack') out.fnpack = argv[++i];
        else if (argv[i] === '--out') out.out = argv[++i];
        else throw new Error('unknown argument: ' + argv[i]);
    }
    return out;
}

function readVersion() {
    const manifest = fs.readFileSync(path.join(SRC_DIR, 'manifest'), 'utf8');
    const m = manifest.match(/^version\s*=\s*(.+?)\s*$/m);
    if (!m) throw new Error('version not found in fnos-app/manifest');
    const v = m[1].replace(/^v/, '');
    if (!/^[0-9]+(\.[0-9]+)*$/.test(v)) throw new Error('invalid version: ' + v);
    return v;
}

function copyTree(src, dst, rel) {
    fs.mkdirSync(dst, { recursive: true });
    for (const it of fs.readdirSync(src, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
        if (it.name === '.DS_Store') continue;
        const r = rel ? rel + '/' + it.name : it.name;
        if (r === 'app/server/node_modules') continue;
        if (/^app\/ui\/images\/dk-.*\.png$/.test(r)) continue;
        const s = path.join(src, it.name);
        const d = path.join(dst, it.name);
        if (it.isDirectory()) copyTree(s, d, r);
        else if (it.isFile()) fs.copyFileSync(s, d);
    }
}

function findFnpack(explicit) {
    const cands = [];
    if (explicit) cands.push(explicit);
    if (process.env.FNPACK) cands.push(process.env.FNPACK);
    cands.push('C:\\fnpack-1.3.4-windows-amd64');
    for (const c of cands) {
        try {
            if (c && fs.statSync(c).isFile()) return c;
        } catch (e) { /* try next */ }
    }
    const probe = spawnSync('fnpack.exe', ['--help'], { stdio: 'ignore' });
    if (!probe.error && probe.status === 0) return 'fnpack.exe';
    throw new Error('fnpack not found; pass --fnpack <path> or set FNPACK (default: C:\\fnpack-1.3.4-windows-amd64)');
}

function octal(num, width) {
    return Math.floor(num).toString(8).padStart(width - 1, '0') + '\0';
}

function tarHeader(name, size, mode, typeflag) {
    const h = Buffer.alloc(512, 0);
    h.write(name, 0, 100, 'utf8');
    h.write(octal(mode, 8), 100, 8, 'ascii');
    h.write(octal(0, 8), 108, 8, 'ascii');
    h.write(octal(0, 8), 116, 8, 'ascii');
    h.write(octal(size, 12), 124, 12, 'ascii');
    h.write(octal(mtime, 12), 136, 12, 'ascii');
    h.write('        ', 148, 8, 'ascii');
    h.write(typeflag, 156, 1, 'ascii');
    h.write('ustar\0', 257, 6, 'ascii');
    h.write('00', 263, 2, 'ascii');
    h.write('root', 265, 32, 'ascii');
    h.write('root', 297, 32, 'ascii');
    h.write(octal(0, 8), 329, 8, 'ascii');
    h.write(octal(0, 8), 337, 8, 'ascii');
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += h[i];
    h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
    return h;
}

function makeEntry(name, data, mode) {
    const type = data === null ? '5' : '0';
    if (Buffer.byteLength(name) > 99) throw new Error('tar name too long: ' + name);
    const size = data ? data.length : 0;
    const chunks = [tarHeader(name, size, mode, type)];
    if (data && data.length) {
        chunks.push(data);
        const pad = (512 - (data.length % 512)) % 512;
        if (pad) chunks.push(Buffer.alloc(pad, 0));
    }
    return Buffer.concat(chunks);
}

function makeTar(entries) {
    return Buffer.concat(entries.map((e) => makeEntry(e.name, e.data, e.mode)).concat([Buffer.alloc(1024, 0)]));
}

function walkStage(relDir, absDir, opts, list) {
    for (const it of fs.readdirSync(absDir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
        if (it.name === '.DS_Store') continue;
        const abs = path.join(absDir, it.name);
        const rel = relDir ? relDir + '/' + it.name : it.name;
        if (it.isDirectory()) {
            list.push({ name: opts.prefix + rel, data: null, mode: 0o755 });
            walkStage(rel, abs, opts, list);
        } else if (it.isFile()) {
            list.push({ name: opts.prefix + rel, data: fs.readFileSync(abs), mode: opts.execDir ? 0o755 : 0o644 });
        }
    }
}

function main() {
    const args = parseArgs(process.argv.slice(2));
    const version = readVersion();
    const outFpk = path.resolve(ROOT, args.out || path.join('dist', `${APP_NAME}-${version}-x86.fpk`));

    console.log(`=== ${APP_NAME} fpk 本机打包 version=${version} ===`);

    // 1) 图标检查
    for (const f of ['ICON.PNG', 'ICON_256.PNG', 'app/ui/images/icon_64.png', 'app/ui/images/icon_256.png']) {
        if (!fs.existsSync(path.join(SRC_DIR, f))) throw new Error('missing icon: fnos-app/' + f + ' (run: node scripts/gen-icons.js)');
    }

    // 2) 暂存
    fs.rmSync(STAGE_ROOT, { recursive: true, force: true });
    copyTree(SRC_DIR, STAGE_APP, '');
    for (const f of fs.readdirSync(path.join(STAGE_APP, 'cmd'))) {
        const p = path.join(STAGE_APP, 'cmd', f);
        if (fs.statSync(p).isFile()) fs.chmodSync(p, 0o755);
    }

    // 3) 调用本机 fnpack 校验并生成原始 fpk
    const fnpack = findFnpack(args.fnpack);
    const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'd2l-fnpack-'));
    console.log('--> fnpack:', fnpack);
    const r = spawnSync(fnpack, ['build', '--nosign', '-d', STAGE_APP], { cwd: tmpOut, encoding: 'utf8' });
    const rawFpk = path.join(tmpOut, `${APP_NAME}.fpk`);
    if (r.status !== 0 || !fs.existsSync(rawFpk)) {
        fs.rmSync(tmpOut, { recursive: true, force: true });
        throw new Error('fnpack build failed (status=' + r.status + '): ' + ((r.stdout || '') + (r.stderr || '')).trim().slice(-600));
    }
    const rawSize = fs.statSync(rawFpk).size;
    console.log(`--> fnpack 原始包: ${rawSize} 字节（权限 0666/0777，下面按 Unix 规范重新组装）`);
    fs.rmSync(tmpOut, { recursive: true, force: true });

    // 4) 重新组装 app.tgz（目录 0755、文件 0644）：内容为 config/、server/、ui/
    const appEntries = [];
    const addAppDir = (name, abs) => {
        appEntries.push({ name, data: null, mode: 0o755 });
        walkStage('', abs, { prefix: name + '/', execDir: null }, appEntries);
    };
    addAppDir('config', path.join(STAGE_APP, 'config'));
    addAppDir('server', path.join(STAGE_APP, 'app', 'server'));
    addAppDir('ui', path.join(STAGE_APP, 'app', 'ui'));
    const appTgz = zlib.gzipSync(makeTar(appEntries), { level: 9 });
    const checksum = crypto.createHash('md5').update(appTgz).digest('hex');

    // 5) 更新 manifest 的 checksum（统一为 LF 换行，避免 Windows 源码中的 CRLF 进入包内）
    let manifest = fs.readFileSync(path.join(STAGE_APP, 'manifest'), 'utf8').replace(/\r\n/g, '\n');
    if (/^checksum\s*=\s*[0-9a-fA-F]+\s*$/m.test(manifest)) {
        manifest = manifest.replace(/^checksum\s*=\s*[0-9a-fA-F]+\s*$/m, 'checksum              = ' + checksum);
    } else {
        manifest = manifest.replace(/\s*$/, '\n') + 'checksum              = ' + checksum + '\n';
    }

    // 6) 组装外层 fpk：app.tgz 0644、cmd/* 0755、目录 0755、其他文件 0644
    //    顺序：app.tgz、cmd/、config/、ICON.PNG、ICON_256.PNG、manifest、wizard/
    const outer = [{ name: 'app.tgz', data: appTgz, mode: 0o644 }];
    const addDir = (dir, execDir) => {
        const abs = path.join(STAGE_APP, dir);
        if (!fs.existsSync(abs)) return;
        outer.push({ name: dir, data: null, mode: 0o755 });
        walkStage('', abs, { prefix: dir + '/', execDir }, outer);
    };
    addDir('cmd', 'cmd');
    addDir('config', null);
    outer.push({ name: 'ICON.PNG', data: fs.readFileSync(path.join(STAGE_APP, 'ICON.PNG')), mode: 0o644 });
    outer.push({ name: 'ICON_256.PNG', data: fs.readFileSync(path.join(STAGE_APP, 'ICON_256.PNG')), mode: 0o644 });
    outer.push({ name: 'manifest', data: Buffer.from(manifest, 'utf8'), mode: 0o644 });
    addDir('wizard', null);

    const fpk = zlib.gzipSync(makeTar(outer), { level: 9 });

    fs.mkdirSync(path.dirname(outFpk), { recursive: true });
    fs.writeFileSync(outFpk, fpk);
    console.log(`--> 已写入: ${outFpk}`);
    console.log(JSON.stringify({ size: fpk.length, appTgzMd5: checksum, entries: outer.length }));
}

try {
    main();
} catch (e) {
    console.error('[ERROR]', e && e.message ? e.message : e);
    process.exit(1);
}
