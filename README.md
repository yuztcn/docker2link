# docker快捷方式（docker2link）

飞牛 NAS（fnOS）原生应用：把 Docker 容器或自定义地址一键生成快捷方式到飞牛桌面。

- 应用包名：`docker2link`
- 应用名称：`Docker快捷方式`
- 应用作者：`yuztcn`

## 功能

- **从容器添加**：
  - 自动读取全部 Docker 容器（含已停止容器）与端口映射，支持容器名/镜像名搜索、运行状态标记、仅本机端口提示、多端口切换。

  - **点击容器后自动把容器名称填入“图标名称”**（可手动修改；切换容器时，自动填入的名称会同步更新为新容器名，手动改过的标题会保留；关闭重开弹窗后恢复自动填充）。

  - 选择容器后自动填入 `http://<当前访问主机>:<宿主端口>/`。

  - **选择容器后自动提取并预览容器图标**：从容器 Web 页面提取图标（HTML `<link rel="icon">` / `apple-touch-icon` / `web manifest` / `/favicon.ico`，含 `data:` 内嵌图），支持 PNG、ICO（内嵌 PNG 与 BMP）、GIF；提取不到时使用默认生成的“首字母 + 渐变圆角方块”图标，并在界面如实提示“未提取到容器图标，已使用默认图标”。

  - 点击图标位可上传**自定义图标**（浏览器裁剪为 256×256 PNG 保存），也可一键清除自定义图标恢复容器图标。

- **自定义地址添加**：支持任意 `http://` / `https://` 地址，自动解析协议、主机、端口与路径参数。

- **打开方式**：`在浏览器新标签打开（推荐，兼容性最好）` 或 `在飞牛窗口内打开（iframe）`。

- **可见性**：`所有用户可见`（默认，写入全部飞牛用户）或仅自己可见（仅当前登录用户可见）。

- **快捷桌面管理**：卡片列表、复制地址、编辑（名称 / 地址 / 打开方式 / 可见性，“会打开：”预览）、`桌面显示` 开关、移除确认（移除不影响容器与数据）。

  - **编辑时更换图标**（1.0.5）：编辑弹窗点击图标位可上传自定义图标（裁剪为 256×256 PNG，即时预览，保存后生效）；若当前为自定义图标，可一键"恢复默认图标"重新提取站点图标/生成图，也可"取消更换"放弃本次改动。外部应用的快捷方式在恢复时回到其原图标，不会破坏原图标资源。

- **兼容其它应用的 Docker 快捷方式**：飞牛桌面上由其它应用（如牛管家 `cowbutler`）创建的 `.docker.<容器>-p<端口>` 快捷方式可在列表中直接查看与管理（带“其它应用”标签），再次添加同一容器时不重复创建而是合并更新；删除或改图标不会破坏外部应用的原图标资源。

- **卸载可选保留**（1.0.5）：卸载向导中可选择"保留 Docker 容器快捷方式（推荐）"或"卸载时一并删除本应用创建的 Docker 容器快捷方式"；默认为保留。`uninstall_init` 先备份 Docker 快捷方式（数据目录 `.uninstall-keep/`），飞牛卸载器清理 `entry` 表后由 `uninstall_callback` 启动的后台收尾进程把条目写回、通知桌面刷新并确认稳定，卸载后桌面继续显示容器快捷方式（无需刷新页面或重开桌面）；应用未重装期间图标显示为系统默认占位图，重装后恢复原图标并可继续管理。自定义地址快捷方式随应用卸载一并移除；Docker 容器本身及其数据始终不受影响。升级覆盖安装时会自动跳过清理，不会丢失快捷方式。

- **桌面即时生效**：新增、编辑、切换“桌面显示”、移除快捷方式完成后，后端会通知 `trim_sac` 向桌面推送变更事件，飞牛桌面保持打开时即时更新图标（无需 F5 刷新浏览器或重开桌面）；未打开的桌面在下次打开时自然显示最新结果。

- **零额外运行依赖**：后端只使用 Node.js 内置模块（含纯 JS 的 PNG 编码、GIF 解码与 ICO/BMP 解析）；通过 Unix 套接字接入飞牛统一网关，不额外占用 TCP 端口。

## 目录结构

```
docker2link/
├─ fnos-app/                    飞牛 fpk 应用源码
│  ├─ manifest                  应用元数据（docker2link / 1.0.10 / yuztcn）
│  ├─ ICON.PNG / ICON_256.PNG   应用中心图标（64 / 256）
│  ├─ app/
│  │  ├─ ui/                    前端单页
│  │  │  ├─ index.html          页面结构（以 ES 模块方式加载入口 app.js）
│  │  │  ├─ app.js              前端入口：全局事件绑定与初始化
│  │  │  ├─ js/                 前端 ES 模块
│  │  │  │  ├─ dom.js           DOM 与文本辅助函数
│  │  │  │  ├─ api.js           接口请求封装
│  │  │  │  ├─ ui.js            轻提示与弹窗栈
│  │  │  │  ├─ icon-file.js     本地图片读取与 256×256 PNG 裁剪
│  │  │  │  ├─ desktop-list.js  卡片列表渲染与显示开关/复制操作
│  │  │  │  ├─ add-modal.js     添加弹窗（容器/自定义/图标预览）
│  │  │  │  ├─ edit-modal.js    编辑弹窗（含更换/恢复图标）
│  │  │  │  ├─ delete-modal.js  移除确认弹窗
│  │  │  │  ├─ about-modal.js   “关于”弹窗
│  │  │  │  └─ window-title.js  窗口标题栏/标签标题显示版本号
│  │  │  ├─ style.css           页面样式
│  │  │  ├─ config              网关入口配置
│  │  │  └─ images/             界面图标（64 / 256）
│  │  └─ server/                后端服务（仅使用 Node.js 内置模块）
│  │     ├─ server.js           进程入口：HTTP 服务、启动与优雅退出
│  │     └─ lib/
│  │        ├─ config.js        环境变量与路径配置
│  │        ├─ api.js           /api/* 接口路由
│  │        ├─ static.js        前端静态资源与 SPA 深链接回落
│  │        ├─ http-utils.js    请求主机解析、JSON 响应与请求体读取
│  │        ├─ errors.js        业务错误 AppError
│  │        ├─ logger.js        日志输出
│  │        ├─ store.js         快捷方式业务层（增删改查/图标查询/切换显示）
│  │        ├─ desktop-notify.js 桌面即时刷新通知（写库后调用 trim_sac 推送 entryChange）
│  │        ├─ shortcuts/       业务拆分：fields / meta / url / external / sql / view
│  │        ├─ icons/           图标拆分：index（统一出口）/ codec / favicon / files
│  │        ├─ db.js            psql 访问飞牛数据库
│  │        ├─ docker.js        Docker 容器发现
│  │        └─ png.js           纯 JS PNG 编码与默认图标生成
│  ├─ cmd/                      生命周期脚本：main(start/stop/status) 与 install/uninstall/upgrade/config 钩子
│  ├─ config/                   privilege（root 运行）、resource
│  └─ wizard/                   config（安装向导配置，空）、uninstall（卸载保留/删除快捷方式选项）
├─ scripts/
│  ├─ build-fpk.sh              构建 fpk（NAS / Unix，缺失图标时自动生成）
│  ├─ build-fpk-win.js          Windows 本机构建 fpk（调用本机 fnpack 并标准化权限与 checksum）
│  └─ gen-icons.js              生成应用图标
├─ tests/
│  ├─ TEST-REPORT.md            测试报告
│  ├─ e2e-105-edit-icon.json    1.0.5 编辑图标端到端结果（13 / 13）
│  ├─ e2e-104-*.json            1.0.4 界面自动化测试原始结果
│  ├─ desktop-check-104.json    1.0.4 真实飞牛桌面验证结果
│  ├─ e2e-*.json / desktop-*.json  1.0.2 阶段的历史测试记录
│  ├─ screenshots/              页面与桌面截图（v105-01–07 为 1.0.5，v104-01–18 为 1.0.4，01–18 为 1.0.2；含内网地址，未随仓库分发，仅本地留存）
│  └─ scripts/                  Playwright 测试脚本（凭据仅从环境变量读取）
├─ dist/
│  ├─ docker2link-1.0.9-x86.fpk 当前版本构建产物（142,346 字节，本机 Windows fnpack 构建并已安装运行）
│  ├─ docker2link-1.0.8-x86.fpk 上一版本构建产物（141,312 字节，本机 Windows fnpack 构建，历史）
│  ├─ docker2link-1.0.7-x86.fpk 历史版本构建产物（138,584 字节，本机 Windows fnpack 构建）
│  ├─ docker2link-1.0.6-x86.fpk 历史版本构建产物（139,496 字节，NAS 官方 fnpack 构建）
│  ├─ docker2link-1.0.5-x86.fpk 历史版本构建产物（139,458 字节）
│  └─ docker2link-1.0.4-x86.fpk 历史版本构建产物
└─ README.md
```

> 前端使用原生 ES 模块（无构建步骤）：`index.html` 通过 `<script type="module" src="app.js?v=__V__">` 加载入口，相对导入 `js/*.js`；后端静态资源服务放行 `/app.js`、`/style.css` 与 `/js/*.js`（`/images/*` 为图片目录，响应头为 `Cache-Control: no-cache`）。因此不能直接以 `file://` 打开 `index.html`，需通过应用服务（`/app/docker2link/` 或本机调试端口）访问。

## 环境要求

- 飞牛 NAS（fnOS ≥ 0.9.0，x86_64）
- NAS 上已安装 `nodejs_v22` 应用（`cmd/main` 会依次查找 `/var/apps/nodejs_v22/target/bin/node`、`/usr/local/apps/@appcenter/nodejs_v22/bin/node`、`PATH` 中的 `node` 等）
- 构建时使用 `fnpack` 与 `bash`：可在 NAS 上使用系统自带 `/usr/trim/bin/fnpack`，或在本机 Windows 使用 `fnpack-1.3.4-windows-amd64`（配合 Node.js 运行 `scripts/build-fpk-win.js`）
- 应用以 `root` 身份运行（`config/privilege`），以便调用 `/usr/bin/docker` 与 `/usr/bin/psql`

## 构建

### 本机 Windows（推荐，无需 SSH 到 NAS）

需要本机已有 Node.js 与 Windows 版 `fnpack`（默认路径 `C:\fnpack-1.3.4-windows-amd64`，也可用 `--fnpack` 或环境变量 `FNPACK` 指定）。在仓库根目录执行：

```powershell
node scripts/build-fpk-win.js
# 或指定输出：node scripts/build-fpk-win.js --out dist\docker2link-1.0.9-x86.fpk
# 产物：dist/docker2link-<version>-x86.fpk
```

脚本会：

1. 检查图标并把 `fnos-app/` 暂存到 `.build/stage/docker2link`（清理 `dk-*.png` 图标缓存、`.DS_Store`、`app/server/node_modules`）；
2. 调用本机 `fnpack build --nosign -d <stage>` 校验并生成原始 fpk（Windows 版 fnpack 写出的 Unix 权限为 `0666/0777`，不直接作为最终产物）；
3. 按飞牛规范重新组装 fpk：内层 `app.tgz`（`config/`、`server/`、`ui/`）目录 `0755`、文件 `0644`，外层 `app.tgz` / `config/*` / `ICON*.PNG` / `wizard/*` 为 `0644`、`cmd/*` 与目录为 `0755`、owner `root:root`，`manifest` 统一 LF 换行并写入 `checksum = md5(app.tgz)`。


### NAS / Unix

在 NAS 上进入源码目录后执行：

```bash
PATH=/var/apps/nodejs_v22/target/bin:$PATH ./scripts/build-fpk.sh
# 产物：dist/docker2link-<version>-x86.fpk
```

脚本会：

1. 若 `fnos-app/ICON.PNG` 等图标缺失，先调用 `node scripts/gen-icons.js` 生成；
2. 暂存到 `.build/stage/docker2link`，清理 `dk-*.png` 图标缓存、`.DS_Store`、`node_modules` 等；
3. 使用 `fnpack build --nosign` 构建；若 `--nosign` 不支持则回退到普通构建或手工打包（`app.tgz` + manifest `checksum`）。

> 构建产物为**未签名包**。若飞牛系统开启了对未签名 / 第三方应用的安装限制，请先开启对应选项（开发者模式 / 允许第三方应用），或使用自己的签名证书重新执行 `fnpack build`。
>
> 当前 `dist/` 中有 `docker2link-1.0.9-x86.fpk`（142,346 字节，MD5 `2481ba1011f3ed6863f8eb6723c85f88`，使用本机 Windows 版 `fnpack` 构建并经权限标准化，已安装运行）。`dist/docker2link-1.0.8-x86.fpk`（141,312 字节，MD5 `d1a862ce53314ad8d8b7be4930b0431b`）、`docker2link-1.0.7-x86.fpk`（138,584 字节，MD5 `06683c9254cde63c8c0416420644a645`）、`docker2link-1.0.6-x86.fpk`（139,496 字节，MD5 `dec184afb8eec05002c22c8f8567660c`）与 `docker2link-1.0.5-x86.fpk`、`docker2link-1.0.4-x86.fpk` 为历史版本构建产物。

## 安装、升级与卸载

```bash
# 在 NAS 上（需要 root 权限）
sudo appcenter-cli install-fpk /path/to/docker2link-1.0.9-x86.fpk --volume 1
sudo appcenter-cli status docker2link
sudo appcenter-cli list | grep docker2link
```

- **安装**：应用中心生成记录（当前安装环境 app id = `139`），状态变为 `running`；主入口 `docker2link.main` 由安装器自动写入桌面入口库，飞牛桌面会出现“Docker快捷方式”图标。通过卸载（保留）再安装的方式升级后，保留的 Docker 快捷方式 `entry` 行需要同步为新 app id（`UPDATE entry SET app_id='<新 app id>' WHERE source='trim.app-center' AND app_name='docker2link' AND service_name LIKE 'docker2link.docker.%'`）。
- **升级**：对已安装应用重新执行 `install-fpk` 覆盖安装即可。`cmd/upgrade_init` 会写入 `/tmp/docker2link-upgrading` 标记并停止旧进程，`cmd/upgrade_callback` 删除标记；升级窗口内 `uninstall_init` 会跳过清理，避免丢失已有快捷方式。
- **卸载**（1.0.5）：在飞牛应用中心卸载时，向导会询问如何处理本应用创建的 Docker 容器快捷方式：
  - **保留（默认，推荐）**：仅移除自定义地址快捷方式（`docker2link.custom.*`）。`uninstall_init` 把 Docker 容器快捷方式（`docker2link.docker.*` 的 `entry` 与 `user_desktop_entry` 行）备份到数据目录 `.uninstall-keep/`；由于飞牛卸载器会在 `uninstall_callback` 返回后再清理 `entry` 表中 `app_name='docker2link'` 的条目，`uninstall_callback` 会启动脱离会话的后台收尾进程（`setsid`），等待清理完成后从备份写回条目，写回成功后调用 `trim_sac` 推送 `entryChange` 通知让桌面立即恢复显示（无需刷新页面），并连续确认条目稳定后清理备份；恢复日志保存在数据目录 `uninstall-restore.log`（含 `notify desktop refresh: ...` 记录）。应用未重装期间桌面图标显示为系统默认占位图，数据目录中的图标与元数据保留，重装后自动恢复原图标并可继续管理。
  - **删除**：同时移除本应用创建的 Docker 容器与自定义地址快捷方式，并清空元数据与图标缓存。
  - 两种方式都不会触碰 Docker 容器或其它应用数据；直接执行脚本（无向导环境变量）时按"保留"处理。

## 使用说明

1. 登录飞牛 NAS，在桌面点击“Docker快捷方式”图标，或在应用中心打开该应用（网关地址 `/app/docker2link/`）。
2. 点击右上角 **+ 添加**：
   - **从容器添加**：在列表中搜索并选择一个容器：
     - “图标名称”会自动填入容器名称，可继续修改；
     - 地址自动填入 `http://<当前访问主机>:<宿主端口>/`，如有多个映射端口可点击“映射端口”标签切换；
     - 左侧图标位自动显示从容器 Web 页面提取到的图标（并提示“已自动提取容器图标”）；若未提取到则显示默认图标并提示“未提取到容器图标，已使用默认图标”；
     - 点击图标位可上传自定义图标。
   - **自定义地址**：填写名称（必填，最多 200 字）与地址。
   - 选择打开方式与“所有用户可见”，点击 **添加到飞牛桌面**。
3. 回到飞牛桌面：桌面页面保持打开时会通过 `entryChange` 通知立即显示新图标（无需刷新页面或重开桌面）；若桌面尚未打开，直接回到/打开桌面即可看到。点击图标按所选方式打开目标服务。
4. 在应用页面中可随时复制地址、编辑、切换“桌面显示”开关或移除快捷方式，变更会即时同步到已打开的飞牛桌面（移除仅删除桌面图标，容器与数据不受影响）。
5. **编辑图标**（1.0.5）：点击卡片"编辑"，在编辑弹窗中点击左侧图标位即可上传自定义图标（裁剪为 256×256 PNG，立即预览，保存后生效）；若当前已是自定义图标，可点击"恢复默认图标"重新提取站点图标/生成图，并在保存前预览恢复效果；改动未保存时可点"取消更换/保留原图标"还原。保存后桌面已打开的页面会即时更新（无需刷新或重开桌面）。
6. **关于 / 检查更新**：点击右上角“关于”打开弹窗查看应用名称、版本，可通过右上角 X、点击遮罩或 Esc 关闭；“检查更新”按钮当前置灰不可点击（占位，暂未实现检查逻辑）。

## 实现原理

### 网关接入与用户身份

- `app/ui/config` 为入口 `docker2link.main` 声明 `type: "iframe"`、`gatewayPrefix: "/app/docker2link"`、`gatewaySocket: "app.sock"`、`url: "/app/docker2link/"`。
- 后端 HTTP 服务监听 `${TRIM_APPDEST}/app.sock`（Unix 套接字，权限 0666）。网关转发请求时可能带 `/app/docker2link` 前缀，后端会剥离前缀，并对 `/app/docker2link`（无尾斜杠）返回 302 到 `/app/docker2link/`；`index.html` 内联 `<base href>` 作为兜底，保证相对资源正常加载。前端 `app.js` 为 ES 模块入口，依赖 `js/` 下的模块文件，由后端静态资源服务一并提供。
- 当前用户来自网关透传的 `X-Trim-Userid` 请求头（本地调试可用 `X-D2L-Uid` 覆盖）；“全部用户”列表来自 `getent passwd` 中 uid 1000–59999（排除 65534），可用环境变量 `D2L_USERS` 覆盖。

### 桌面入口数据库（PostgreSQL `trim_sac`）

- `entry` 表：新增行使用 `source='trim.app-center'`、`app_name='docker2link'`，唯一键 `(source, app_name, service_name)`：
  - Docker 容器：`service_name = docker2link.docker.<容器名>-p<端口>`
  - 自定义地址：`service_name = docker2link.custom.<主机/端口/路径摘要>`（冲突时追加 `-2`、`-3`）
  - `title` 为 JSON 字符串（带双引号），`icon` 为 `/app-center-static/serviceicon/docker2link/ui/images/dk-<slug>_{0}.png`
  - `open_type` 为 `url` 或 `iframe`；`url` 为 JSON：`{"host"?: "...", "protocol": "http", "port": "9850", "path": "/"}`（`host` 为空表示当前飞牛主机，桌面端据此合成最终地址）
  - `state='running'`、`micro_app=false`、`native_app=false`、`app_source='thirdparty'`、`app_id` 取 `appcenter.app` 中当前记录 id
- `user_desktop_entry` 表：每个可见用户一行 `item_type='entry'`；`sort = COALESCE(MAX(sort),0)+10`；`桌面显示` 开关通过更新 `is_deleted` 实现；可见性通过该用户是否有未删除行体现。
- 外部快捷方式（其它应用创建的 `*.docker.<容器>-p<端口>` 行）：按容器 + 端口匹配，列表接口以 `app=<外部应用名>`、`external=true` 返回；更新/隐藏/删除时带上 `app` 参数，只改动对应应用归属的行。
- 所有写操作通过 `psql -X -q -At -v ON_ERROR_STOP=1` 以事务执行，并在服务内串行化；SQL 字符串统一单引号转义。
- 本地元数据（标题、容器名、镜像、打开方式、可见性、图标 slug、图标来源等）保存在 `${D2L_DATA}/shortcuts.json`（原子写）；即使元数据缺失，也可从 `entry` / `user_desktop_entry` 行恢复基本显示。

### 桌面即时刷新

- 飞牛桌面前端（`/` 页面的 WebSocket）监听两类实时事件：
  - 消息中心通知 `from='trim.sac'` 且 `data.eventId='entryChange'`：收到后立即重新调用 `getEntryList` 与 `getUserDesktop` 刷新桌面图标；
  - 域事件 `domainEvent: { event: 'user-desktop-entry-change', from: 'trim-sac' }`。
- `trim_sac` 只在其自身的 shortcut 接口成功写入条目后发出 `entryChange` 通知，直接写数据库不会触发。因此本应用保持原有 SQL 写入逻辑不变，在每次写入成功后调用 `trim_sac` 的本地 HTTP 接口（Unix 套接字 `/var/run/trim_sac.socket`）：
  - `POST /sac/entry/v1/updateShortcutState`，请求体 `{ appType:'installed', sourceName:'trim.app-center', appName:'docker2link', serviceName, state }`，把某条本应用已存在条目的 `state` 写回当前值（仅刷新该行 `updated_at`），优先选择普通快捷方式，没有时回退 `docker2link.main`，不会改动其他应用的条目；
  - 鉴权请求头：`Sac-Ts` 为当前毫秒时间戳，`Sac-Sign` 为 `md5("trim.sac`" + ts + "`" + machineId)`（machineId 读取自 `/usr/trim/etc/machine_id`）；
  - `trim_sac` 保存后推送 `entryChange`，桌面立即刷新，新增 / 编辑 / 桌面显示开关 / 移除（含外部快捷方式）均即时生效，无需 F5 或重开桌面。
- 通知采用 best-effort：套接字或 machine id 不可用、请求超时（1.5s）或返回非 0 时只记录 `notifyDesktopRefresh failed` 日志（同一错误 60 秒内只记一次），不会让快捷方式操作失败。
- 卸载保留场景：后台收尾进程（`uninstall_callback` 的 `--restore-keep` 模式）在写回条目成功后用 `curl --unix-socket` + `md5sum` 调用同一接口并记录 `notify desktop refresh: ...` 到 `uninstall-restore.log`；若条目又被动过，下一次写回后会重新通知。由于飞牛卸载器会先删除条目并通知桌面，桌面页面可能在卸载瞬间短暂重新加载（约 0.2–0.4 秒），随后自动恢复显示，无需人工刷新。
- 调试时可用环境变量 `D2L_SAC_SOCKET`、`D2L_MACHINE_ID_FILE` 覆盖默认套接字与 machine id 文件路径（`desktop-notify.js`）。

### 图标

- `fetchFavicon(originUrl)` 的提取顺序（同源限制，单请求 1.5s 超时、512KB 上限、最多跟随 2 次同源重定向）：
  1. 抓取容器页面 HTML（最多 384KB），解析 `<link rel="icon">` / `shortcut icon` / `apple-touch-icon` 与 `<meta name="msapplication-TileImage">`；
  2. 先使用 HTML 内嵌的 `data:image/*`（如 Adminer 的 `data:image/gif;base64,...`）；
  3. 再依次尝试外链图标（跳过 SVG）与 web manifest 中的 `icons`（按尺寸降序，跳过 SVG）；
  4. 最后回退到 `/favicon.ico`。
- 图片解析（纯 JS）：PNG（4–1024px）、ICO（内嵌 PNG 或 1/4/8/24/32 位 BMP 条目）、GIF（LZW 解码首帧，支持调色板、透明色、隔行扫描、局部帧偏移）；GIF 与小图（最大边 < 128）按整数倍最近邻放大到 256×256 PNG 居中输出。**SVG、JPEG、WebP 图标暂不栅格化**，会被跳过并最终回退默认图标。
- 抓不到图标时用 `lib/png.js` 生成 256px 圆角渐变方块 + 首字母（无 ASCII 字母时绘制 2×2 圆角网格），再按面积平均降采样到 64px。
- 预览与保存使用同一提取逻辑：选择容器时 `/api/container-icon?container=<名>&port=<端口>` 用 `127.0.0.1:<端口>` 抓取并返回 PNG（不落盘）；保存快捷方式时 `ensureIcon` 对 Docker 容器同样优先使用 `127.0.0.1:<端口>`（NAS 本机访问 LAN IP 可能不通），自定义网址先访问用户填写的地址、失败再回退回环地址；因此卡片图标、桌面图标与选择时的预览一致。
- 文件同时写入 `${D2L_DATA}/icons/` 与 `${D2L_UI}/images/`（即桌面静态资源目录），桌面图标地址直接可用；应用启动时会把 `data/icons` 同步到 `ui/images`。自定义图标（`iconData`，256×256 PNG data URL）直接写入 64/256 文件，不再抓站点图标。

## 接口说明（应用内部 `/api/*`，经飞牛网关访问）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `api/health` | 健康检查：`{ ok, app, name, version }` |
| GET | `api/desktop` | 当前用户的快捷方式列表（含 `onDesktop`、`allUsers`、`iconUrl`、`app`、`external` 等） |
| POST | `api/desktop` | 新增或更新快捷方式。`docker` 模式：`{ mode:"docker", container, url, title?, openType, allUsers, iconData? }`；`custom` 模式：`{ mode:"custom", title, url, openType, allUsers, iconData? }`。`iconData` 为 `data:image/png;base64,...` 自定义图标。同一容器同一端口重复添加时为更新；若已存在其它应用的同容器快捷方式则原地合并更新 |
| PUT | `api/desktop` | 编辑快捷方式：`{ service, app?, title, url?, openType, allUsers, iconData?, iconReset? }`。`iconData`（`data:image/png;base64,...`）设为自定义图标；`iconReset: true` 恢复为自动提取/生成的默认图标（外部应用快捷方式恢复为其原图标）；两者都不传则保留原图标 |
| DELETE | `api/desktop?service=<service>&app=<app?>` | 移除快捷方式（同时清理本应用对应的 `entry`、`user_desktop_entry` 与无引用图标；删除外部快捷方式时不删外部应用原图标） |
| POST | `api/desktop/toggle` | 切换桌面显示：`{ service, app?, on: true\|false }` |
| GET | `api/containers` | Docker 容器列表（含镜像、运行状态、映射端口、仅本机标记等） |
| GET | `api/container-icon?container=<名>&port=<宿主端口>` | 选择容器时预览提取的图标（PNG）。响应头 `X-Icon-Source: favicon` 表示提取到站点图标，`generated` 表示使用默认生成图；附加 `&meta=1` 时返回 JSON `{ ok, source }`。同一容器 + 端口的结果缓存 5 分钟（供预览图与 meta 查询共用） |
| GET | `api/icon?service=<service>&app=<app?>&size=64\|256` | 返回快捷方式图标 PNG。附加 `&preview=1` 时**不落盘**地预览"恢复默认图标"后的效果（按当前地址重新提取站点图标/生成图；外部应用快捷方式返回其原图标），供编辑弹窗在保存前展示 |

后端环境变量：`D2L_APPNAME`、`D2L_VERSION`、`D2L_APPDEST`、`D2L_PKGVAR`、`D2L_DATA`、`D2L_UI`、`D2L_SOCKET`、`D2L_SAC_SOCKET`、`D2L_MACHINE_ID_FILE`；设置 `D2L_PORT` 时还会额外监听 `127.0.0.1:<PORT>` 便于调试。

## 测试

### 测试环境

- 被测试应用：飞牛 NAS（fnOS），1.0.9（关于弹窗缓存刷新 + 窗口标题栏版本号）已安装并运行（`running`，app id `139`）；已完成真机界面、飞牛桌面窗口标题栏与刷新后重开验证；`1.0.7` 已完成去“关闭”按钮与打包权限验证；`1.0.6` 已完成只读浏览器回归验证、桌面即时刷新真机验证（新增/修改/开关/删除共 15/15 步 × 2 次）与卸载保留真机验证；`1.0.4` 为完整端到端测试验证版本；1.0.5 编辑图标 13 项检查为历史端到端记录。
- 测试机：Windows + 本机 Chrome（headless）+ `playwright-core`，使用真实飞牛登录态访问 `/app/docker2link/` 与飞牛桌面 `/`。
- Docker 环境：13 个容器（10 个运行中、3 个已停止），涵盖多端口、host 网络、仅 127.0.0.1 映射、无端口、端口无响应等多种情况。
- 飞牛桌面上原有其它应用创建的两条外部快捷方式（`青龙`、`云微`，归属 `cowbutler`），用于验证外部快捷方式兼容；1.0.8 验证时 `cowbutler` 已不在已安装应用列表中，对应外部条目已不存于 `entry` 表（与本应用操作无关）。

### 关键验证结果

- **点击容器自动填名称**：选中 `1Panel-adminer-w1cn` 后 `#add-title` 自动变为 `1Panel-adminer-w1cn`，切换 `searxng` 后变为 `searxng`；手动改为“我的手动标题”后切容器仍保留手动标题，关闭重开弹窗后恢复自动填充为容器名。
- **容器图标提取**：
  - `1Panel-adminer-w1cn`（Adminer 6.2.0，9850）：页面无可用 `/favicon.ico`（返回 HTML），真正图标是 HTML 内 `<link rel='icon' href='data:image/gif;base64,...'>` 16×16 GIF；1.0.4 解码该 GIF 并放大为 256×256 PNG（1228 字节，`X-Icon-Source: favicon`），预览、卡片图标与桌面静态图标（`dk-1panel-adminer-w1cn-p9850_64/256.png`）内容完全一致。
  - `searxng`（8800）：提取到 261×261 PNG（5036 字节，`favicon`）。
  - `python`（5000，端口无响应）：回退默认生成图（256×256，`generated`），界面如实提示“未提取到容器图标，已使用默认图标，点击左侧可自定义”。
- **真实桌面**：添加后重新打开飞牛桌面，`1Panel-adminer-w1cn` 图标显示为 Adminer 数据库圆柱 + 红色符号图标，`Jellyfin 影音` 正常出现；清理后重新打开桌面，两条快捷方式消失，主图标“Docker快捷方式”保留。
- **外部快捷方式兼容**：飞牛桌面上由牛管家创建的 `青龙`（`cowbutler.docker.qinglong-p15700`）与 `云微`（`cowbutler.docker.woc-panel-p36080`）在列表中正常显示并带“其它应用”标签；测试清理后两条外部快捷方式及其用户可见性保持不变。
- **经典流程回归**：自定义地址添加、重复添加更新、刷新持久化、编辑/预览/保存、桌面显示开关、复制地址、重开飞牛桌面、移除确认与取消均正常，浏览器控制台无 JS 错误。

### 测试数据清理与最终状态

| 项目 | 状态 |
| --- | --- |
| `trim_sac.entry` | 仅保留 `docker2link.main` 主入口（app_id=118）；另有 `cowbutler` 的两条外部快捷方式未被修改 |
| `user_desktop_entry` | `docker2link` 除主入口外 0 行 |
| 应用图标目录 `ui/images/` | 仅保留 `icon_64.png`、`icon_256.png`，测试生成的 `dk-*.png` 已清理 |
| 元数据 `data/shortcuts.json` | `{}` |
| 应用 `data/icons/` | 空 |
| 应用状态 | 已安装并运行中（`running`，版本 `1.0.4`） |
| Docker 容器 | 测试过程未启动、停止或修改任何容器 |
| 卸载清理 SQL | 已通过 `BEGIN … ROLLBACK` 事务验证语法与执行正常 |

### 当前最终状态（1.0.9）

| 项目 | 状态 |
| --- | --- |
| 应用状态 | 已安装并运行中（`running`，版本 `1.0.9`，app id `139`） |
| `trim_sac.entry` | 本应用：`docker2link.main`（标题 `Docker快捷方式`，`app_id=139`）；1.0.8 被重装后快捷方式数据目录已为空，`1Panel` 等既有快捷方式在本次安装前已不存在（本轮未重建）；原有 `cowbutler` 外部快捷方式因该应用已不在已安装列表，条目已不存在 |
| `user_desktop_entry` | `docker2link.main` 1 行（未删除） |
| 元数据 `data/shortcuts.json` | 当前不存在（应用内暂无快捷方式） |
| 本机打包脚本 | `scripts/build-fpk-win.js` 生成的 1.0.9 包外层布局、内层文件、权限（`0644/0755`）、owner（`root`）与 `checksum = md5(app.tgz)` 均校验通过 |
| 测试数据清理 | 本轮升级后的界面/桌面验证未新增/修改快捷方式数据；`.uninstall-keep/` 备份已清理；无残留恢复进程 |
| Docker 容器 | 测试过程未启动、停止或修改任何容器 |

### 复现测试

测试脚本位于 `tests/scripts/`，依赖 `playwright-core` 与本机 Chrome；凭据只从环境变量读取，不会写入任何文件。在 `tests/scripts` 目录下执行（PowerShell 示例）：

```powershell
npm i playwright-core   # 或设置 NODE_PATH 指向已有的 playwright-core
$env:NAS_USER = '<飞牛用户名>'
$env:NAS_PASS = '<飞牛密码>'
node login.js
node e2e.js phase1       # 自动填名称 / 提取图标 / 添加与持久化
node e2e.js phase2       # 静态图标 / 编辑 / 开关 / 复制 / 重开桌面 / 移除 / 清理
node desktop-check-104.js # 真实飞牛桌面图标验证（自带清理）
node e2e.js cleanup      # 兜底清理
```

可选环境变量：`NAS_BASE`（默认 `http://192.168.1.2:5666`）、`CHROME_PATH`、`D2L_STATE`（登录态文件，默认系统临时目录）、`D2L_SHOTS`（截图目录）、`D2L_OUT`（结果 JSON 路径）。

> 注意：`phase1 → phase2` 需按顺序执行（phase2 依赖 phase1 创建的三条测试快捷方式）；`desktop-check-104.js` 与 `e2e.js cleanup` 可独立执行并负责清理测试数据，仅改动本应用创建的测试条目，不触碰其它应用的快捷方式。

### 已知限制与说明

- 安装包未签名，安装前需确认 NAS 允许未签名 / 第三方应用；应用依赖 NAS 上的 `nodejs_v22` 提供 Node 运行时。
- 图标提取仅支持 PNG / ICO（内嵌 PNG 或 BMP）/ GIF 与 HTML 中 `data:` 内嵌图；**SVG、JPEG、WebP 图标暂不栅格化**，仅提供 SVG 图标的容器会回退为默认首字母图标并在界面提示“未提取到容器图标”。
- 图标提取仅请求容器 Web 页面同源的地址（含 web manifest 指向的同源图标），不访问外部域名。
- 主界面已移除“重开飞牛桌面”按钮及其实现代码；桌面页面保持打开时新增/编辑/开关/移除/卸载保留都会通过 `entryChange` 通知即时更新，如需手动刷新可直接刷新浏览器或重新打开桌面页。卸载（保留）时由于平台先删除条目再通知桌面，桌面已打开的页面可能出现约 0.2–0.4 秒的短暂重载，随后自动恢复显示，无需人工刷新。
- “检查更新”按钮当前为置灰禁用占位，暂未实现版本检查逻辑；后续接入更新检查时再开放点击。
- “在飞牛窗口内打开”依赖目标站点允许被 iframe 嵌入；若目标站点返回 `X-Frame-Options` 或 CSP `frame-ancestors` 限制，将无法在窗口内显示（应用界面已提示改用新标签打开）。
- 快捷方式地址仅支持 `http://` 与 `https://`；地址中的 `#hash` 片段不会写入桌面入口。

## 安全说明

- 仓库源码、测试脚本、截图与文档中均不包含 NAS 账号密码等明文凭据（已扫描确认）。
- 后端以 `root` 运行，但只读取 Docker 容器信息；新增/删除只作用于本应用自己的 `trim.app-center` + `docker2link` 条目，对外部快捷方式只在用户主动操作时更新对应 `app_name` 的行，不触碰其它应用与容器数据。
- 图标提取只访问目标容器页面同源的 `http://127.0.0.1:<端口>`（或用户填写的地址），限制响应大小与超时，不跟随跨源重定向。
- 用户身份由飞牛统一网关与 `X-Trim-Userid` 请求头确定，应用内不保存用户密码。
- 建议仅在个人可信 NAS 上使用；如需对外分发，请使用自己的证书签名并审查 `cmd/` 与 `app/server/` 中的系统调用。
