#!/usr/bin/env bash
#
# docker2link —— 飞牛 fpk 打包脚本
#
# 优先使用官方 fnpack 打包；找不到 fnpack 时退回手工 tar + md5 checksum 等价实现。
# 用法（在源码根目录或任意位置执行均可）：
#   bash scripts/build-fpk.sh
# 产物：dist/docker2link-<version>-x86.fpk

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
APP_NAME="docker2link"
APP_DIR="${ROOT_DIR}/fnos-app"
STAGE_ROOT="${ROOT_DIR}/.build/stage"
STAGE_APP="${STAGE_ROOT}/${APP_NAME}"
DIST_DIR="${ROOT_DIR}/dist"

# ---------------------------------------------------------------- 图标
need_icons=0
for f in \
    "${APP_DIR}/ICON.PNG" \
    "${APP_DIR}/ICON_256.PNG" \
    "${APP_DIR}/app/ui/images/icon_64.png" \
    "${APP_DIR}/app/ui/images/icon_256.png"; do
    [ -f "${f}" ] || need_icons=1
done
if [ "${need_icons}" = "1" ]; then
    if command -v node >/dev/null 2>&1; then
        echo "--> 图标缺失，使用 Node 生成应用图标..."
        (cd "${ROOT_DIR}" && node scripts/gen-icons.js)
    else
        echo "!! 缺少应用图标（ICON.PNG / ICON_256.PNG / app/ui/images/icon_*.png），且未找到 node 无法生成" >&2
        exit 1
    fi
fi

VERSION="${VERSION:-$(awk -F= '/^version/{gsub(/[ \t]/,"",$2); print $2; exit}' "${APP_DIR}/manifest")}"
VERSION="${VERSION#v}"
if ! printf '%s' "${VERSION}" | grep -Eq '^[0-9]+(\.[0-9]+)*$'; then
    echo "!! 版本号格式非法: ${VERSION}" >&2
    exit 1
fi

echo "=== docker2link fpk 构建 version=${VERSION} ==="

# ---------------------------------------------------------------- 暂存目录
rm -rf "${STAGE_ROOT}" 2>/dev/null || true
mkdir -p "${STAGE_ROOT}" "${DIST_DIR}"
cp -a "${APP_DIR}" "${STAGE_APP}"
find "${STAGE_APP}" -name '.DS_Store' -delete 2>/dev/null || true
# 构建目录里不能混入运行期数据与测试图标
rm -f "${STAGE_APP}/app/ui/images/dk-"*.png 2>/dev/null || true
rm -rf "${STAGE_APP}/app/server/node_modules" 2>/dev/null || true
chmod +x "${STAGE_APP}/cmd/"* 2>/dev/null || true

# ---------------------------------------------------------------- fnpack
FNPACK=""
for cand in fnpack /usr/trim/bin/fnpack /usr/local/bin/fnpack /usr/bin/fnpack; do
    if command -v "${cand}" >/dev/null 2>&1 || [ -x "${cand}" ]; then
        FNPACK="${cand}"
        break
    fi
done

FPK_OUT="${DIST_DIR}/${APP_NAME}-${VERSION}-x86.fpk"
rm -f "${FPK_OUT}" 2>/dev/null || true

manual_pack() {
    local app_dir="$1"
    local out="$2"
    local work="${ROOT_DIR}/.build/pack"
    rm -rf "${work}" 2>/dev/null || true
    mkdir -p "${work}/payload"
    cp -a "${app_dir}/app/." "${work}/payload/"
    cp -a "${app_dir}/config" "${work}/payload/config"
    tar -czf "${work}/app.tgz" -C "${work}/payload" .
    local checksum
    checksum="$(md5sum "${work}/app.tgz" | awk '{print $1}')"
    grep -v '^checksum[[:space:]]*=' "${app_dir}/manifest" > "${work}/manifest"
    printf 'checksum              = %s\n' "${checksum}" >> "${work}/manifest"
    cp -a "${app_dir}/cmd" "${work}/cmd"
    cp -a "${app_dir}/config" "${work}/config"
    cp -a "${app_dir}/wizard" "${work}/wizard"
    cp "${app_dir}/ICON.PNG" "${app_dir}/ICON_256.PNG" "${work}/"
    tar -czf "${out}" -C "${work}" manifest app.tgz cmd config wizard ICON.PNG ICON_256.PNG
}

if [ -n "${FNPACK}" ]; then
    echo "--> 使用官方 fnpack 打包: ${FNPACK}"
    set +e
    (cd "${STAGE_APP}" && "${FNPACK}" build --nosign) 2>&1 | sed 's/^/    /'
    rc=${PIPESTATUS[0]}
    if [ "${rc}" != "0" ] || [ ! -f "${STAGE_APP}/${APP_NAME}.fpk" ]; then
        echo "--> fnpack build --nosign 未成功，尝试不带 --nosign..."
        (cd "${STAGE_APP}" && "${FNPACK}" build) 2>&1 | sed 's/^/    /' || true
    fi
    set -e
    if [ -f "${STAGE_APP}/${APP_NAME}.fpk" ]; then
        mv "${STAGE_APP}/${APP_NAME}.fpk" "${FPK_OUT}"
    else
        echo "!! fnpack 未产出 ${APP_NAME}.fpk，退回手工打包" >&2
        manual_pack "${STAGE_APP}" "${FPK_OUT}"
    fi
else
    echo "--> 未找到 fnpack，使用手工打包（app.tgz + md5 checksum）"
    manual_pack "${STAGE_APP}" "${FPK_OUT}"
fi

echo "[OK] 构建完成: ${FPK_OUT}"
ls -lh "${FPK_OUT}"
