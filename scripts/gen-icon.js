// gen-icon.js —— 图标生成脚本：手写 PNG 编码（无第三方依赖），生成应用图标与托盘图标
const fs = require('fs'); // 文件系统：写入 PNG
const path = require('path'); // 路径模块：定位输出目录
const zlib = require('zlib'); // zlib：PNG 的 IDAT 压缩

// CRC32 查表实现（PNG 块校验必需）
const CRC_TABLE = (() => { // 立即执行构造 256 项表
  const t = new Uint32Array(256); // 表数组
  for (let n = 0; n < 256; n++) { // 遍历每个字节值
    let c = n; // 初始值
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; // 标准 CRC32 多项式迭代
    t[n] = c >>> 0; // 存表
  }
  return t; // 返回表
})();

// 计算字节缓冲的 CRC32
function crc32(buf) {
  let c = 0xffffffff; // 初始值
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); // 逐字节查表
  return (c ^ 0xffffffff) >>> 0; // 取反得结果
}

// 构造一个 PNG 块：长度 + 类型 + 数据 + CRC
function chunk(type, data) {
  const len = Buffer.alloc(4); // 长度字段
  len.writeUInt32BE(data.length); // 写入数据长度
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]); // 类型+数据
  const crc = Buffer.alloc(4); // CRC 字段
  crc.writeUInt32BE(crc32(body)); // 写入校验
  return Buffer.concat([len, body, crc]); // 拼接完整块
}

// 生成 size×size 的 RGBA PNG：蓝色圆角底 + 白色笔记横线
function makeIcon(size) {
  const px = Buffer.alloc(size * size * 4); // 像素缓冲（RGBA）
  const r = size >= 32 ? 6 : 3; // 圆角半径随尺寸缩放
  const bg = [37, 99, 235]; // 背景蓝色 #2563eb
  const lineYs = size >= 32 ? [10, 15, 20] : [5, 8, 11]; // 三条横线的 y 坐标
  const lineX0 = size >= 32 ? 8 : 4; // 横线左端
  const lineX1 = size >= 32 ? 24 : 12; // 横线右端
  for (let y = 0; y < size; y++) { // 遍历行
    for (let x = 0; x < size; x++) { // 遍历列
      // 圆角矩形判定：四角区域检查到角圆心的距离
      let inside = true; // 默认在矩形内
      const cx = x < r ? r : x >= size - r ? size - r - 1 : x; // 角圆心 x
      const cy = y < r ? r : y >= size - r ? size - r - 1 : y; // 角圆心 y
      if ((x < r || x >= size - r) && (y < r || y >= size - r)) { // 处于四角区域
        inside = (x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r; // 距离判定
      }
      const isLine = inside && lineYs.some((ly) => y >= ly && y < ly + (size >= 32 ? 2 : 1)) && x >= lineX0 && x < lineX1; // 是否白色横线
      const i = (y * size + x) * 4; // 像素偏移
      if (!inside) { px[i + 3] = 0; continue; } // 圆角外全透明
      const c = isLine ? [255, 255, 255] : bg; // 横线白色否则蓝色
      px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; px[i + 3] = 255; // 写 RGBA
    }
  }
  // 组装 PNG 原始扫描行：每行前置滤波字节 0（None）
  const raw = Buffer.alloc((size * 4 + 1) * size); // 原始数据
  for (let y = 0; y < size; y++) { // 逐行拷贝
    raw[y * (size * 4 + 1)] = 0; // 滤波类型 None
    px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4); // 拷贝像素行
  }
  const ihdr = Buffer.alloc(13); // IHDR 数据
  ihdr.writeUInt32BE(size, 0); // 宽
  ihdr.writeUInt32BE(size, 4); // 高
  ihdr[8] = 8; // 位深 8
  ihdr[9] = 6; // 颜色类型 RGBA
  // 拼接 PNG：签名 + IHDR + IDAT + IEND
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), // PNG 签名
    chunk('IHDR', ihdr), // 头块
    chunk('IDAT', zlib.deflateSync(raw)), // 压缩像素
    chunk('IEND', Buffer.alloc(0)) // 结束块
  ]);
}

// 输出目录：项目根/assets
const outDir = path.join(__dirname, '..', 'assets'); // 图标目录
fs.mkdirSync(outDir, { recursive: true }); // 确保存在
fs.writeFileSync(path.join(outDir, 'icon.png'), makeIcon(32)); // 应用图标 32×32
fs.writeFileSync(path.join(outDir, 'tray.png'), makeIcon(16)); // 托盘图标 16×16
console.log('图标已生成：assets/icon.png, assets/tray.png'); // 完成提示
