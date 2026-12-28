'use strict';

// 生成应用自身图标（需要 Node.js 运行）：
//   fnos-app/ICON.PNG            64x64
//   fnos-app/ICON_256.PNG        256x256
//   fnos-app/app/ui/images/icon_64.png
//   fnos-app/app/ui/images/icon_256.png
// 用法：node scripts/gen-icons.js

const fs = require('fs');
const path = require('path');
const { makeTile } = require('../fnos-app/app/server/lib/png.js');

const root = path.resolve(__dirname, '..', 'fnos-app');
const imagesDir = path.join(root, 'app', 'ui', 'images');
fs.mkdirSync(imagesDir, { recursive: true });

// 蓝色渐变圆角方块 + 白色 2x2 应用网格（与界面左上角「快捷桌面」图形一致）
const tile = makeTile('docker2link', '快捷桌面', 0);

fs.writeFileSync(path.join(root, 'ICON.PNG'), tile.png64);
fs.writeFileSync(path.join(root, 'ICON_256.PNG'), tile.png256);
fs.writeFileSync(path.join(imagesDir, 'icon_64.png'), tile.png64);
fs.writeFileSync(path.join(imagesDir, 'icon_256.png'), tile.png256);

console.log('generated icons: 64=' + tile.png64.length + ' bytes, 256=' + tile.png256.length + ' bytes');
