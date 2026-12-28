# docker2link 测试报告

- 应用：`Docker快捷方式`（包名 `docker2link`，作者 `yuztcn`）；真机已验证版本 `1.0.4`，源码当前版本 `1.0.5`
- 测试对象：飞牛 NAS（fnOS，`192.168.1.2:5666`）上已安装并运行的应用（app id `118`）
- 测试日期：2026-12-21
- 测试方式：真实浏览器（本机 Chrome headless + `playwright-core`，复用真实飞牛登录态）端到端操作应用页面与真实飞牛桌面，并同步通过 `curl`（Unix 套接字）/ `psql` / `ls` 核对 NAS 侧接口、数据库与图标文件
- 总结：
  - **1.0.4 共 55 项自动化检查全部通过，0 失败**（界面自动化 29 + 15 + 2 项，真实飞牛桌面 9 项）。
  - **1.0.5 新增编辑图标 13 项端到端检查全部通过，0 失败**（`e2e-105-edit-icon.json`）。1.0.5 源码还包含卸载保留选项与显示名错别字修正；该版本尚未在 NAS 上重新安装做真机回归。

## 0. 本次修复与验证结论

针对反馈“打开应用后点击容器，要自动把容器名称添加到‘图标名称’中，容器图标也一并提取添加”：

1. **点击容器自动填入容器名称**：已实现并验证。点击任意容器后“图标名称”自动变为容器名（如 `1Panel-adminer-w1cn`、`searxng`、`python`）；切换容器时自动同步为新容器名；手动修改过的标题在切换容器时保留；关闭并重新打开添加弹窗后恢复自动填充。
2. **容器图标一并提取添加**：
   - 1.0.3 已实现选择容器时调用 `api/container-icon` 实时提取并预览站点图标；
   - 本次排查发现 Adminer（`1Panel-adminer-w1cn`）的 `/favicon.ico` 返回的是 HTML 而非图标，真正图标是页面 HTML 内 `<link rel='icon' href='data:image/gif;base64,...'>`（16×16 GIF），原提取逻辑只识别 PNG/ICO-PNG 会回退成首字母图。1.0.4 增强了提取逻辑并在 NAS 上重新打包安装，实测：
     - Adminer：从 HTML `data:image/gif` 解码并放大为 256×256 PNG（1228 字节，`X-Icon-Source: favicon`），预览、卡片图标、飞牛桌面图标均为真实的 Adminer 图标；
     - searxng：提取到 261×261 PNG favicon（5036 字节）；
     - python（5000 端口无响应）：回退默认生成图并在界面如实提示“未提取到容器图标，已使用默认图标”。
   - 修复了保存图标时抓取地址不一致的问题：Docker 容器保存时优先访问 `http://127.0.0.1:<端口>`（实测 NAS 本机访问自身 LAN IP 端口不通），与选择时的预览保持同一来源，避免“预览是真实图标、保存后变成首字母图”。
3. **相关回归**：自定义地址、重复添加更新、编辑、桌面显示开关、复制地址、重开飞牛桌面、移除确认/取消、外部快捷方式兼容（青龙 / 云微）全部通过。

## 1. 结果汇总

| 阶段 | 脚本 / 场景 | 结果文件 | 通过/总数 |
| --- | --- | --- | --- |
| 阶段 1 | `e2e.js phase1`：初始列表与外部快捷方式标签 → 自动填名称/提取图标（Adminer / searxng / python）→ 手动标题保护 → 添加容器与自定义地址 → 重复添加更新 → 刷新持久化 | `e2e-104-phase1.json` | 29 / 29 |
| 阶段 2 | `e2e.js phase2`：桌面静态图标 URL → 编辑弹窗与保存 → 关闭桌面显示与刷新保持 → 重新打开开关 → 复制地址 → 重开飞牛桌面 → 移除确认/取消 → 清理与外部快捷方式保留 | `e2e-104-phase2.json` | 15 / 15 |
| 清理 | `e2e.js cleanup`：通过接口与界面清理测试快捷方式 | `e2e-104-cleanup.json` | 2 / 2 |
| 真实桌面 | `desktop-check-104.js`：添加 Adminer 与 Jellyfin 影音 → 真实飞牛桌面图标出现并引用本应用图标 → 静态图标资源内容校验 → 清理后消失 | `desktop-check-104.json` | 9 / 9 |
| **合计** | | | **55 / 55（0 失败）** |

所有测试截图保存在 `screenshots/`（`v104-*`）：

| 截图 | 内容 |
| --- | --- |
| `v104-01-list-initial.png` | 初始快捷桌面（外部快捷方式“青龙”“云微”带“其它应用”标签） |
| `v104-02-add-docker.png` | 添加弹窗·从容器添加（13 个容器，运行中带绿点） |
| `v104-03-adminer-selected.png` | 选中 `1Panel-adminer-w1cn`：名称自动填入、真实 Adminer 图标预览、提示“已自动提取容器图标” |
| `v104-04-python-default-icon.png` | 选中 `python`：默认生成图（P 方块），提示“未提取到容器图标，已使用默认图标” |
| `v104-05-list-one-docker.png` | 添加容器快捷方式后的卡片（图标为提取到的 Adminer 图标） |
| `v104-06-add-custom.png` | 自定义地址页签 |
| `v104-07-list-three.png` | 三条自有卡片（Docker 容器 / 自定义 / 窗口内打开 / 私有可见） |
| `v104-08-list-after-update.png` | 重复添加同一容器更新为“Adminer 数据库” |
| `v104-09-edit-modal.png` | 编辑弹窗与“会打开：”预览 |
| `v104-10-list-after-edit.png` | 保存编辑后的卡片（Adminer 数据库管理） |
| `v104-11-toggle-off.png` | 关闭“桌面显示”开关后的卡片（虚线 .off） |
| `v104-12-toggle-off-persisted.png` | 刷新后关闭状态保持 |
| `v104-13-delete-confirm.png` | 移除确认框 |
| `v104-14-list-after-delete.png` | 移除“私有测试”后的列表 |
| `v104-15-cleanup.png` | phase2 清理后的列表（自有快捷方式清空，外部快捷方式保留） |
| `v104-16-cleanup-final.png` | 兜底清理完成后 |
| `v104-17-desktop-shortcuts.png` | 真实飞牛桌面：主图标 + `1Panel-adminer-w1cn`（Adminer 真实图标）+ `Jellyfin 影音` |
| `v104-18-desktop-after-cleanup.png` | 清理并重开桌面后：快捷方式图标消失，主图标仍在 |

## 1b. 1.0.5 编辑图标验证（新增功能）

> 1.0.5 在 1.0.4 基础上新增"编辑时更换/恢复图标"，并完成 13 项端到端检查，全部通过（`tests/e2e-105-edit-icon.json`，`consoleErrors: []`）。该版本源码还包含卸载保留选项（向导 `wizard/uninstall` + `cmd/uninstall_init`）与应用显示名错别字修正（`Docker快递方式` → `Docker快捷方式`）；1.0.5 安装包已在本地按 `build-fpk.sh` 手工打包等价逻辑构建（`dist/docker2link-1.0.5-x86.fpk`，63,923 字节，目录结构/权限位/manifest 编码与 checksum 已核对），但**尚未在 NAS 上重新安装做真机回归**。

### 结果概要（1.0.5）

| 测试阶段 | 结果文件 | 通过 / 总数 |
| --- | --- | --- |
| 编辑图标：初始自动图标 → 自定义图标上传/预览/保存 → 后端标记 → 恢复默认图标预览/保存 → 取消更换 → 清理与既有快捷方式保留 → 无 JS 错误 | `tests/e2e-105-edit-icon.json` | 13 / 13 |
| 卸载保留选项（代码已实现，需在 NAS 上做真机卸载验证） | — | 未真机验证 |

### 编辑图标详细测试项（13 项）

| # | 检查项 | 结果 | 说明 |
| --- | --- | --- | --- |
| 1 | 测试快捷方式创建成功，初始图标为自动提取的 Adminer 图标 | 通过 | `api/icon` 返回 PNG 1228 字节，256×256 |
| 2 | 编辑弹窗图标位可点击更换，初始提示"点击左侧图标可更换图标" | 通过 | `#edit-icon-clear` 初始隐藏 |
| 3 | 选择新图标后立即预览（裁剪为 256×256 PNG）并提示保存后生效 | 通过 | 状态文案"已选择新图标，保存后生效"，按钮变"取消更换" |
| 4 | 保存后卡片图标更换为自定义图标 | 通过 | `api/icon` 返回 PNG 3035 字节，256×256 |
| 5 | 后端标记为自定义图标 | 通过 | `iconSource=custom`、`hasCustomIcon=true`、`canResetIcon=true` |
| 6 | 自定义图标的编辑弹窗显示"当前为自定义图标"并提供"恢复默认图标" | 通过 | 状态文案"当前为自定义图标"，按钮可见 |
| 7 | 点击"恢复默认图标"后预览重新提取的默认图标并提示保存后恢复 | 通过 | `api/icon?...&preview=1`，状态"保存后将恢复默认图标"，按钮变"保留原图标" |
| 8 | 保存后卡片图标恢复为自动提取的 Adminer 图标 | 通过 | `api/icon` 回到 PNG 1228 字节 |
| 9 | 后端恢复为自动图标 | 通过 | `iconSource=favicon`、`hasCustomIcon=false` |
| 10 | 点击"取消更换"后恢复编辑前的图标状态 | 通过 | 状态回到"点击左侧图标可更换图标"，图标位 256px |
| 11 | 测试快捷方式已清理 | 通过 | — |
| 12 | 用户已有快捷方式（searxng）未受影响 | 通过 | `docker2link.docker.searxng-p8800` 仍在 |
| 13 | 浏览器控制台无 JS 错误 | 通过 | `consoleErrors: []` |

### 1.0.5 测试截图（`screenshots/v105-*`）

| 截图 | 内容 |
| --- | --- |
| `v105-01-edit-default.png` | 编辑弹窗·自动图标，提示"点击左侧图标可更换图标" |
| `v105-02-edit-new-icon.png` | 选择新图标后立即预览，提示"已选择新图标，保存后生效" |
| `v105-03-card-custom-icon.png` | 保存后卡片显示自定义图标 |
| `v105-04-edit-custom-state.png` | 自定义图标编辑弹窗，显示"当前为自定义图标"与"恢复默认图标" |
| `v105-05-edit-reset-preview.png` | 点击"恢复默认图标"后预览重新提取的图标，提示"保存后将恢复默认图标" |
| `v105-06-card-restored-icon.png` | 保存后卡片恢复为自动提取的 Adminer 图标 |
| `v105-07-after-cleanup.png` | 测试清理后的列表 |

## 2. 详细测试项

### 阶段 1：自动填名称 / 自动提取图标 / 添加与持久化（29 项，`e2e-104-phase1.json`）

| # | 检查项 | 结果 | 说明 |
| --- | --- | --- | --- |
| 1 | 初始列表加载正常（本应用无遗留测试条目） | 通过 | 自有卡片 0，列表仅 2 条外部快捷方式 |
| 2 | 其它应用创建的 Docker 快捷方式可显示且带“其它应用”标签 | 通过 | `青龙`（`cowbutler.docker.qinglong-p15700`）与 `云微`（`cowbutler.docker.woc-panel-p36080`）标签含“其它应用” |
| 3 | 容器列表加载（13 个，运行中标记存在） | 通过 | 13 个容器，10 个运行中绿点 |
| 4 | 默认页签为“从容器添加”，名称提示“选择容器后自动填入，可修改” | 通过 | 占位符 `图标名称` |
| 5 | 未选容器提交给出提示 | 通过 | Toast：请先选择要添加的容器 |
| 6 | 容器搜索过滤生效 | 通过 | 搜 `adminer` 后仅 1 项 |
| 7 | 选择容器后自动填入容器名称 | 通过 | `#add-title` = `1Panel-adminer-w1cn` |
| 8 | 选择容器后自动填入地址 | 通过 | `http://192.168.1.2:9850/` |
| 9 | 映射端口 chips 显示 | 通过 | `映射端口 9850 → 8080` |
| 10 | 容器行选中高亮 | 通过 | `.crow.on` 数量 1 |
| 11 | Adminer 图标预览加载（256×256，来自容器图标接口） | 通过 | `api/container-icon?container=1Panel-adminer-w1cn&port=9850&t=…` |
| 12 | Adminer 提取到真实站点图标（GIF favicon 解码，PNG 1228 字节） | 通过 | 响应 `X-Icon-Source: favicon`，内容为 PNG 签名，1228 字节 |
| 13 | 图标提示为“已自动提取容器图标” | 通过 | 文案“已自动提取容器图标，点击左侧可自定义” |
| 14 | 切换容器后名称同步更新为 searxng | 通过 | 标题 `searxng`，地址 `http://192.168.1.2:8800/` |
| 15 | searxng 提取到真实站点图标（favicon 5036 字节） | 通过 | 261×261 PNG，`X-Icon-Source: favicon` |
| 16 | 无图标容器提示“未提取到容器图标，已使用默认图标” | 通过 | `python` 5000 端口无响应，`X-Icon-Source: generated`，256×256 默认图（5530 字节） |
| 17 | 手动修改的标题在切换容器时保留 | 通过 | 改为“我的手动标题”后切换 `searxng` 仍保留 |
| 18 | 重新打开添加弹窗后标题恢复自动填充为容器名 | 通过 | 再次选择 Adminer，标题自动为 `1Panel-adminer-w1cn` |
| 19 | 容器快捷方式卡片出现（名称自动取容器名） | 通过 | 标题 `1Panel-adminer-w1cn` |
| 20 | service 命名符合 `docker2link.docker.<容器>-p<端口>` | 通过 | `docker2link.docker.1Panel-adminer-w1cn-p9850` |
| 21 | 保存后卡片图标与提取的容器图标一致（PNG 1228 字节） | 通过 | 卡片图标 URL 返回 `image/png` 1228 字节，`naturalWidth=256` |
| 22 | 自定义页签提示与占位符切换 | 通过 | “必填，最多 200 字”；占位符“比如 Jellyfin 影音” |
| 23 | 自定义模式未填名称给出提示 | 通过 | Toast：请填写名称（最多 200 字） |
| 24 | 自定义快捷方式卡片出现 | 通过 | `Jellyfin 影音` · 自定义 · 新标签打开 |
| 25 | 三条自有卡片与标签/计数正确 | 通过 | 计数 `5 个图标`（2 外部 + 3 自有）；第三条“私有测试”·自定义·窗口内打开 |
| 26 | 卡片 URL 带路径与查询参数 | 通过 | `http://192.168.1.2:8800/search?q=demo` |
| 27 | 重复添加同一容器为更新（不新增卡片，标题更新） | 通过 | 自有卡片仍 3 张，标题更新为“Adminer 数据库” |
| 28 | 刷新页面后三条自有快捷方式仍在 | 通过 | 持久化正常 |
| 29 | 浏览器控制台无 JS 错误 | 通过 | 无 pageerror / console error |

### 阶段 2：编辑 / 开关 / 复制 / 移除 / 清理（15 项，`e2e-104-phase2.json`）

| # | 检查项 | 结果 | 说明 |
| --- | --- | --- | --- |
| 1 | 桌面静态图标 URL 可访问且为提取到的 PNG（1228 字节） | 通过 | `/app-center-static/serviceicon/docker2link/ui/images/dk-1panel-adminer-w1cn-p9850_64.png` → 200 `image/png`、1228 字节、PNG 签名 |
| 2 | 编辑弹窗回填标题/地址/预览 | 通过 | 标题“Adminer 数据库”，预览与地址一致 |
| 3 | 编辑时“会打开：”实时预览更新 | 通过 | 输入 `http://192.168.1.2:9850/?server=mysql` 后即时更新 |
| 4 | 保存编辑后标题/地址/打开方式更新 | 通过 | 标题变“Adminer 数据库管理”，标签变“窗口内打开” |
| 5 | 关闭桌面显示开关（卡片 .off + aria-checked=false + 提示） | 通过 | Toast：已从桌面隐藏，重开飞牛桌面后生效 |
| 6 | 刷新后关闭状态保持（.off） | 通过 | 卡片仍为 .off |
| 7 | 重新打开桌面显示开关 | 通过 | Toast：已显示到桌面，重开飞牛桌面后生效 |
| 8 | 复制地址按钮给出反馈 | 通过 | Toast：已复制地址 |
| 9 | “重开飞牛桌面”打开新标签页或给出提示 | 通过 | 新标签打开 `http://192.168.1.2:5666/` |
| 10 | 移除确认框文案正确（含名称/地址/不影响容器） | 通过 | 与示例文案一致 |
| 11 | 移除确认框可取消（卡片数不变） | 通过 | 自有卡片仍 3 |
| 12 | 确认移除后卡片减少并提示 | 通过 | 3 → 2，Toast：已移除「私有测试」 |
| 13 | 删除后刷新页面仍为 2 个自有卡片 | 通过 | 持久化删除成功 |
| 14 | 清理全部测试快捷方式（保留外部快捷方式） | 通过 | 自有卡片 0，外部快捷方式仍 2 条 |
| 15 | 浏览器控制台无 JS 错误 | 通过 | — |

### 清理（2 项，`e2e-104-cleanup.json`）

| # | 检查项 | 结果 | 说明 |
| --- | --- | --- | --- |
| 1 | 清理所有测试快捷方式 | 通过 | 自有卡片 0，接口无需额外删除 |
| 2 | 浏览器控制台无 JS 错误 | 通过 | — |

### 真实飞牛桌面验证（9 项，`desktop-check-104.json`）

| # | 检查项 | 结果 | 说明 |
| --- | --- | --- | --- |
| 1 | 已在应用内添加 Adminer 容器快捷方式与 Jellyfin 自定义快捷方式 | 通过 | 通过真实界面添加 |
| 2 | 飞牛桌面上出现 Adminer 快捷方式图标 | 通过 | 图标按钮 128×98 区域存在 |
| 3 | 飞牛桌面上出现 Jellyfin 影音快捷方式图标 | 通过 | 图标按钮 80×80 区域存在 |
| 4 | 桌面图标引用了本应用生成的图标文件（dk-1panel-adminer-w1cn-p9850） | 通过 | 桌面图标 DOM 引用 `dk-1panel-adminer-w1cn-p9850` |
| 5 | 应用主图标「docker快捷方式」仍在桌面 | 通过 | 主入口 `docker2link.main` |
| 6 | 桌面静态图标资源为提取到的 Adminer 图标 PNG（1228 字节） | 通过 | `_64.png` 与 `_256.png` 均 200 `image/png`、1228 字节、PNG 签名 |
| 7 | 清理后重新打开桌面：快捷方式图标已消失 | 通过 | Adminer 与 Jellyfin 均不再出现 |
| 8 | 清理后应用主图标「docker快捷方式」仍在桌面 | 通过 | — |
| 9 | 飞牛桌面页面无 JS 异常 | 通过 | — |

## 3. 现象与说明

1. **Adminer 图标来源**：Adminer 6.2.0 的 `/favicon.ico` 实际返回首页 HTML；真正图标为 HTML `<link rel='icon' href='data:image/gif;base64,…'>`（16×16 GIF，数据库圆柱 + 红色 `<>?`）。1.0.4 解码 GIF 并以最近邻放大到 256×256 PNG，图标呈像素风格但内容为真实 Adminer 图标；`logo.svg` 与 manifest 中仅有 SVG 图标且为白色填充，暂不栅格化，不影响本容器（GIF 优先命中）。
2. **保存时抓取地址**：实测从 NAS 本机请求自身 LAN IP 端口（`http://192.168.1.2:9850/`）返回 `000`（连接不通），但 `http://127.0.0.1:9850/` 正常。因此 1.0.4 保存快捷方式时对 Docker 容器优先用 `127.0.0.1:<端口>` 抓取图标，与选择容器时的预览来源一致；自定义网址仍先访问用户填写地址，失败再回退 `127.0.0.1:<端口>`。
3. **SVG / JPEG / WebP 图标**：当前纯 JS 解码器不支持这些格式；若某容器只提供 SVG 图标（且无 PNG/ICO/GIF），会回退默认生成图，界面提示“未提取到容器图标，已使用默认图标”，属于如实提示而非静默失败。
4. **外部快捷方式**：飞牛桌面上由牛管家创建的“青龙”“云微”两条快捷方式在本应用列表中显示为“其它应用”，测试期间未修改其标题、归属与图标；清理测试数据时保留原状。
5. **历史测试记录**：1.0.2 阶段的 49 项自动化检查（`e2e-phase1.json`、`e2e-phase2.json`、`e2e-phase3.json`、`e2e-cleanup.json`、`desktop-check-with-shortcuts.json`、`desktop-url-open.json`、`desktop-check-after-cleanup.json` 与 `screenshots/01–18.png`）保留在仓库中，其中的“窗口内打开被 Adminer `X-Frame-Options: deny` 拒绝”现象仍成立，应用弹窗已提示改用新标签打开。
6. **卸载重装验证**：1.0.4 的部署过程实际执行了 `appcenter-cli uninstall docker2link` → `install-fpk docker2link-1.0.4-x86.fpk --volume 1`（输出 `Application [docker2link] uninstall success`、`Installation complete`），安装后应用自动启动为 `running`，版本 `1.0.4`，安装后的 `icons.js` / `store.js` / `app.js` 与构建来源 md5 完全一致；`uninstall_init` 清理 SQL 亦经过 `BEGIN … ROLLBACK` 验证。
7. **1.0.5 编辑图标**：编辑弹窗点击图标位上传自定义图片，浏览器裁剪为 256×256 PNG 并即时预览（`state.editIconData`），保存时随 `PUT api/desktop` 以 `iconData` 提交，后端 `store.js` 落盘并标记 `iconSource=custom`。"恢复默认图标"先通过 `api/icon?...&preview=1`（`store.previewAutoIcon`，不落盘）按当前地址重新提取/生成图标供保存前预览，保存时以 `iconReset:true` 由后端重新提取；外部应用快捷方式恢复时回到其原图标，不破坏外部资源。整个流程 13 项端到端检查通过。
8. **1.0.5 卸载保留选项**：`wizard/uninstall` 提供"保留 / 删除 Docker 容器快捷方式"单选（默认保留），`cmd/uninstall_init` 读取 `wizard_keep_docker_shortcuts`：`keep` 仅删 `docker2link.custom.*`、`delete` 同时删 `docker2link.docker.*` 与 `docker2link.custom.*`，两者均不触碰 Docker 容器与其它应用数据；升级窗口（`/tmp/docker2link-upgrading`，600s）内跳过清理。该分支尚未在真机卸载流程中验证。
9. **显示名修正**：1.0.5 源码已将 `manifest` / `config` / `server.js` / `index.html` / `cmd/main` / `wizard/uninstall` / `build-fpk.sh` 中误写的 `Docker快递方式` 统一修正为 `Docker快捷方式`。

## 4. 测试数据清理与最终状态

| 检查项 | 结果 |
| --- | --- |
| `appcenter-cli status docker2link` | `running`（版本 `1.0.4`，app id `118`） |
| `/api/health` | `{"ok":true,"app":"docker2link","name":"docker快捷方式","version":"1.0.4"}` |
| `trim_sac.entry`（app_name=`docker2link`） | 仅 `docker2link.main`（`iframe`，`{"path":"/app/docker2link/"}`） |
| `user_desktop_entry`（app_name=`docker2link`） | 0 行 |
| 其它应用快捷方式 | `cowbutler` 的 `青龙`、`云微` 两条 `entry` 与原有用户可见性保持不变 |
| `ui/images/` | 仅 `icon_64.png`、`icon_256.png` |
| `data/icons/` | 空 |
| `data/shortcuts.json` | `{}` |
| 应用日志 | 无 error / exception / failed 记录 |
| Docker 容器 | 测试前后容器列表与状态均未被修改 |

## 5. 交付物核对

| 交付物 | 路径 | 说明 |
| --- | --- | --- |
| 安装包（真机验证） | `dist/docker2link-1.0.4-x86.fpk` | 62,153 字节，未签名；与 NAS 上已安装运行的 1.0.4 源码 md5 一致 |
| 安装包（1.0.5） | `dist/docker2link-1.0.5-x86.fpk` | 63,923 字节，未签名；本地按手工打包等价逻辑构建，目录结构、`cmd/` 0755 权限、manifest UTF-8 编码与 `checksum=94b3824ab2bf652d4306981fa521a749`（= app.tgz md5）已核对；未真机回归 |
| 历史安装包 | `dist/docker2link-1.0.2-x86.fpk` | 50,112 字节，首个交付版本（历史） |
| 应用源码 | `fnos-app/` | manifest（1.0.5）、cmd 生命周期、Node 后端、前端单页与图标；卸载向导 `wizard/uninstall` |
| 构建脚本 | `scripts/build-fpk.sh`、`scripts/gen-icons.js` | 在 NAS 上调用 `fnpack build --nosign` |
| 测试记录（1.0.5） | `tests/e2e-105-edit-icon.json` | 编辑图标 13 项自动化检查结果 |
| 测试记录（1.0.4） | `tests/e2e-104-*.json`、`tests/desktop-check-104.json` | 原始自动化检查结果 |
| 测试记录（1.0.2） | `tests/e2e-*.json`、`tests/desktop-*.json`、`tests/desktop-iframe-check.log` | 历史测试结果 |
| 测试截图 | `tests/screenshots/v105-01..07.png`（1.0.5）、`v104-01..18.png`（1.0.4）、`01–18.png`（1.0.2） | 应用页面与真实飞牛桌面 |
| 测试脚本 | `tests/scripts/` | `login.js`、`e2e.js`、`desktop-check-104.js`、`desktop-check.js`、`desktop-url-open.js`、`iframe-check.js` |
| 文档 | `README.md`、`tests/TEST-REPORT.md` | 使用、构建、安装、接口与测试说明 |

## 6. 遗留说明

- 1.0.5 的编辑图标功能已通过 13 项端到端检查，但**尚未在 NAS 上重新安装做真机回归**（含真实飞牛桌面图标变化），也未验证卸载保留选项的真机卸载流程；本地构建的安装包 `dist/docker2link-1.0.5-x86.fpk` 已完成结构与校验和核对，安装前建议在 NAS 上用 `scripts/build-fpk.sh` 重新构建一次。
- 1.0.4 未重新执行 1.0.2 时代的“点击桌面图标打开目标服务”交互验证（该流程在 1.0.2 已验证且 1.0.4 未改动打开逻辑）；1.0.4 已重新验证桌面图标出现、图标资源内容、清理后消失与主图标保留。
- 未在飞牛 App Center 图形界面中逐项点击验证，安装与状态均通过 `appcenter-cli` 完成；1.0.4 的卸载与重装已实际执行。
- SVG / JPEG / WebP 站点图标暂不支持栅格化，已在上文“现象与说明”与 README“已知限制”中注明。
- 仓库及文档中不含 NAS 明文凭据（已扫描确认）。
