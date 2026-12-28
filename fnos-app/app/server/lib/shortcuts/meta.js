'use strict';

// 本地元数据（shortcuts.json）读写：保存标题、容器名、打开方式、图标 slug 等补充信息。

const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../config');
const logger = require('../logger');

const META_FILE = path.join(DATA_DIR, 'shortcuts.json');

fs.mkdirSync(DATA_DIR, { recursive: true });

let meta = {};

function loadMeta() {
    try {
        if (fs.existsSync(META_FILE)) {
            const parsed = JSON.parse(fs.readFileSync(META_FILE, 'utf8'));
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) meta = parsed;
        }
    } catch (err) {
        logger.error('loadMeta', err);
        meta = {};
    }
}

function saveMeta() {
    try {
        fs.mkdirSync(DATA_DIR, { recursive: true });
        const tmp = META_FILE + '.tmp-' + process.pid;
        fs.writeFileSync(tmp, JSON.stringify(meta, null, 2));
        fs.renameSync(tmp, META_FILE);
    } catch (err) {
        logger.error('saveMeta', err);
    }
}

function getEntry(service) {
    return meta[service];
}

function setEntry(service, value) {
    meta[service] = value;
}

function deleteEntry(service) {
    delete meta[service];
}

function keys() {
    return Object.keys(meta);
}

// 是否仍有快捷方式引用该图标 slug。
function hasIconSlug(slug) {
    return Object.keys(meta).some((svc) => meta[svc] && meta[svc].iconSlug === slug);
}

loadMeta();

module.exports = {
    META_FILE,
    loadMeta,
    saveMeta,
    getEntry,
    setEntry,
    deleteEntry,
    keys,
    hasIconSlug,
};
