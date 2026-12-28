'use strict';

// Docker 容器发现：读取所有容器的名称、镜像、状态与端口映射。

const { execFile } = require('child_process');
const fs = require('fs');

const DOCKER_BIN = fs.existsSync('/usr/bin/docker') ? '/usr/bin/docker' : 'docker';
const DOCKER_PATH = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';

function execDocker(args, timeout) {
    return new Promise((resolve, reject) => {
        execFile(
            DOCKER_BIN,
            args,
            {
                timeout: timeout || 10000,
                maxBuffer: 32 * 1024 * 1024,
                env: Object.assign({}, process.env, { PATH: DOCKER_PATH }),
            },
            (err, stdout, stderr) => {
                if (err) {
                    const msg = String(stderr || err.message || err).trim();
                    const e = new Error(msg || 'docker command failed');
                    e.code = err.code;
                    reject(e);
                    return;
                }
                resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
            }
        );
    });
}

const WEB_PORTS = new Set([
    80, 443, 3000, 3001, 3002, 4000, 5000, 5001, 5173, 6000, 7000, 7860, 8000, 8001, 8008,
    8080, 8081, 8082, 8083, 8084, 8085, 8086, 8088, 8090, 8096, 8098, 8181, 8288, 8384,
    8443, 8500, 8888, 8989, 9000, 9001, 9080, 9090, 9091, 9096, 9200, 9443, 9850, 10000,
    18080, 18789, 18790, 18791,
]);

// 镜像名/容器名里常见的 Web 服务关键词，用于给映射端口标记 webHint。
const WEB_IMAGE_KEYWORDS = [
    'nginx', 'openresty', 'httpd', 'apache', 'caddy', 'traefik', 'tomcat', 'jetty', 'adminer',
    'phpmyadmin', 'qinglong', 'searxng', 'jellyfin', 'emby', 'plex', 'nextcloud', 'owncloud',
    'alist', 'openlist', 'portainer', 'gitea', 'forgejo', 'grafana', 'prometheus', 'wordpress',
    'typecho', 'halo', 'memos', 'vaultwarden', 'homeassistant', 'home-assistant', 'immich',
    'photoprism', 'qbittorrent', 'transmission', 'syncthing', 'filebrowser', 'cloudreve', 'minio',
    'navidrome', 'audiobookshelf', 'koel', 'ghost', 'discourse', 'mastodon', 'outline', 'bookstack',
    'wiki', 'webui', 'dashboard', 'console', 'manager', 'server', 'registry', 'sonarr', 'radarr',
    'nzbget', 'jdownloader', 'baidupcs', 'zfile', 'kodbox', 'webdav', 'proxy-manager', 'harbor',
    'drone', 'jenkins', 'gitlab', 'rabbitmq', 'kibana', 'airflow', 'nocodb', 'baserow', 'appsmith',
    'tooljet', 'budibase', 'strapi', 'directus', 'supabase', 'umami', 'matomo', 'metabase', 'redash',
    'clickhouse', 'dashy', 'heimdall', 'organizr', 'fenrus', 'flame', 'homepage', 'linkding', 'shlink',
    'yourls', 'pastebin', 'privatebin', 'hedgedoc', 'etherpad', 'drawio', 'excalidraw', 'penpot',
    'freshrss', 'miniflux', 'rsshub', 'n8n', 'node-red', 'nodered', 'esphome', 'zigbee2mqtt',
    'frigate', 'motioneye', 'shinobi', 'zoneminder', 'panel',
];
const WEB_IMAGE_RE = new RegExp(WEB_IMAGE_KEYWORDS.join('|'), 'i');

function addPort(out, hostPort, containerPort, hostIp) {
    const hp = parseInt(hostPort, 10);
    const cp = parseInt(containerPort, 10);
    if (!Number.isFinite(hp) || hp <= 0 || hp > 65535) return;
    const key = hp + '->' + (Number.isFinite(cp) ? cp : '');
    if (out.has(key)) {
        const existing = out.get(key);
        const loopback = hostIp === '127.0.0.1' || hostIp === '::1';
        if (existing.localOnly && !loopback) existing.localOnly = false;
        return;
    }
    const ip = String(hostIp || '');
    out.set(key, {
        hostPort: hp,
        containerPort: Number.isFinite(cp) ? cp : null,
        protocol: 'tcp',
        hostIp: ip,
        localOnly: ip === '127.0.0.1' || ip === '::1',
    });
}

// 读取形如 "8080/tcp": [{ HostPort, HostIp }] 的端口绑定表（仅处理 tcp）。
function addPortBindings(out, bindings) {
    if (!bindings || typeof bindings !== 'object') return;
    for (const key of Object.keys(bindings)) {
        const parts = key.split('/');
        if (parts[1] && parts[1] !== 'tcp') continue;
        const binds = bindings[key];
        if (!Array.isArray(binds)) continue;
        for (const b of binds) {
            if (b && b.HostPort) addPort(out, b.HostPort, parts[0], b.HostIp || '');
        }
    }
}

function collectPorts(c) {
    const out = new Map();

    // 1) NetworkSettings.Ports 是实际生效的映射（键形如 "8080/tcp"）
    addPortBindings(out, c.NetworkSettings && c.NetworkSettings.Ports);

    // 2) HostConfig.PortBindings 兜底（容器已停止时 NetworkSettings.Ports 可能为空）
    if (out.size === 0) {
        addPortBindings(out, c.HostConfig && c.HostConfig.PortBindings);
    }

    // 3) host 网络模式：容器直接使用宿主机端口，ExposedPorts 即常用访问端口
    const netMode = (c.HostConfig && c.HostConfig.NetworkMode) || '';
    if (netMode === 'host') {
        const exposed = c.Config && c.Config.ExposedPorts;
        if (exposed && typeof exposed === 'object') {
            for (const key of Object.keys(exposed)) {
                const parts = key.split('/');
                if (parts[1] && parts[1] !== 'tcp') continue;
                const portKey = parts[0] + '->' + parts[0];
                if (!out.has(portKey)) {
                    const portNum = parseInt(parts[0], 10);
                    out.set(portKey, {
                        hostPort: portNum,
                        containerPort: portNum,
                        protocol: 'tcp',
                        hostIp: '',
                        localOnly: false,
                    });
                }
            }
        }
    }

    const image = String((c.Config && c.Config.Image) || '');
    const name = String(c.Name || '').replace(/^\//, '');
    const ports = Array.from(out.values()).filter((p) => p.hostPort >= 1 && p.hostPort <= 65535);
    for (const p of ports) {
        p.webHint = Boolean(
            WEB_PORTS.has(p.hostPort) ||
            (p.containerPort && WEB_PORTS.has(p.containerPort)) ||
            WEB_IMAGE_RE.test(image) ||
            WEB_IMAGE_RE.test(name)
        );
    }
    ports.sort((a, b) => {
        if (a.webHint !== b.webHint) return a.webHint ? -1 : 1;
        if (a.localOnly !== b.localOnly) return a.localOnly ? 1 : -1;
        return a.hostPort - b.hostPort;
    });
    return ports;
}

function mapContainer(c) {
    const labels = (c.Config && c.Config.Labels) || {};
    const state = String((c.State && c.State.Status) || '').toLowerCase();
    let health = '';
    try {
        health = (c.State && c.State.Health && c.State.Health.Status) || '';
    } catch (_e) {
        health = '';
    }
    const name = String(c.Name || '').replace(/^\//, '');
    return {
        id: String(c.Id || '').slice(0, 12),
        name,
        image: String((c.Config && c.Config.Image) || ''),
        state,
        running: state === 'running',
        health,
        created: c.Created || '',
        startedAt: (c.State && c.State.StartedAt) || '',
        composeProject: labels['com.docker.compose.project'] || '',
        composeService: labels['com.docker.compose.service'] || '',
        hostNetwork: ((c.HostConfig && c.HostConfig.NetworkMode) || '') === 'host',
        ports: collectPorts(c),
    };
}

async function listContainers() {
    let idsOut;
    try {
        idsOut = await execDocker(['ps', '-aq', '--no-trunc'], 10000);
    } catch (err) {
        return { ok: false, error: err.message || 'Docker 不可用', containers: [] };
    }
    const ids = idsOut.stdout.split(/\s+/).map((s) => s.trim()).filter(Boolean);
    if (ids.length === 0) return { ok: true, containers: [], error: '' };

    let inspectOut;
    try {
        inspectOut = await execDocker(['inspect'].concat(ids), 15000);
    } catch (err) {
        return { ok: false, error: err.message || '读取容器详情失败', containers: [] };
    }
    let arr;
    try {
        arr = JSON.parse(inspectOut.stdout);
    } catch (_e) {
        return { ok: false, error: '无法解析 Docker 返回的数据', containers: [] };
    }
    if (!Array.isArray(arr)) arr = [];
    const containers = arr.map(mapContainer);
    containers.sort((a, b) => {
        if (a.running !== b.running) return a.running ? -1 : 1;
        return a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' });
    });
    return { ok: true, containers, error: '' };
}

async function inspectContainer(nameOrId) {
    const name = String(nameOrId || '').trim();
    if (!name || name.startsWith('-') || /[\s;'"`$\\]/.test(name)) {
        return null;
    }
    try {
        const out = await execDocker(['inspect', name], 8000);
        const arr = JSON.parse(out.stdout);
        if (Array.isArray(arr) && arr.length > 0) return mapContainer(arr[0]);
    } catch (_e) {
        return null;
    }
    return null;
}

module.exports = { listContainers, inspectContainer };
