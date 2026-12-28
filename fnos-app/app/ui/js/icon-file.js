// 读取本地图片文件并裁剪为 256x256 PNG data URL（供自定义图标使用）。

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_PNG_BYTES = 768 * 1024;

export function readIconFile(file) {
  return new Promise(function (resolve, reject) {
    if (!file || !/^image\//i.test(file.type || '')) {
      reject(new Error('请选择图片文件'));
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      reject(new Error('图片太大，请选择 8MB 以内的图片'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = function () { reject(new Error('无法读取文件')); };
    reader.onload = function () {
      const img = new Image();
      img.onerror = function () { reject(new Error('图片格式不支持')); };
      img.onload = function () {
        try {
          const size = 256;
          const w = img.naturalWidth || img.width;
          const h = img.naturalHeight || img.height;
          if (!w || !h) { reject(new Error('图片尺寸无效')); return; }
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          const scale = Math.min(size / w, size / h);
          const dw = Math.max(1, Math.round(w * scale));
          const dh = Math.max(1, Math.round(h * scale));
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, Math.round((size - dw) / 2), Math.round((size - dh) / 2), dw, dh);
          const dataUrl = canvas.toDataURL('image/png');
          const b64 = String(dataUrl).replace(/^data:image\/png;base64,/, '');
          const rawSize = Math.floor(b64.length * 3 / 4);
          if (dataUrl.indexOf('data:image/png;base64,') !== 0 || rawSize > MAX_PNG_BYTES) {
            reject(new Error('图片过大，请换一张更小的图片'));
            return;
          }
          resolve(dataUrl);
        } catch (err) {
          reject(err);
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}
