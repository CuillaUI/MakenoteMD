// gen-ico.js —— 把 32×32 PNG 图标包装成 Windows ICO（Vista+ 支持 ICO 内嵌 PNG），供 exe 打包用
const fs = require('fs'); // 文件系统：读 PNG 写 ICO
const path = require('path'); // 路径拼接
const png = fs.readFileSync(path.join(__dirname, '..', 'assets', 'icon.png')); // 读取已生成的 32×32 PNG
const header = Buffer.alloc(6); // ICONDIR 头（6 字节）
header.writeUInt16LE(0, 0); // 保留位=0
header.writeUInt16LE(1, 2); // 类型=1（图标）
header.writeUInt16LE(1, 4); // 图像数量=1
const entry = Buffer.alloc(16); // ICONDIRENTRY（16 字节）
entry[0] = 32; // 宽 32
entry[1] = 32; // 高 32
entry[2] = 0; // 调色板颜色数=0（真彩色）
entry[3] = 0; // 保留位
entry.writeUInt16LE(1, 4); // 色彩平面=1
entry.writeUInt16LE(32, 6); // 位深=32
entry.writeUInt32LE(png.length, 8); // 图像数据字节数
entry.writeUInt32LE(22, 12); // 数据偏移=6+16=22
fs.writeFileSync(path.join(__dirname, '..', 'assets', 'icon.ico'), Buffer.concat([header, entry, png])); // 拼接写入 ICO
console.log('ICO 已生成：assets/icon.ico'); // 完成提示
