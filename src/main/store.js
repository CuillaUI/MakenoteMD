// store.js —— 笔记本文件管理模块：目录树扫描、md 文件读写、新建/重命名/删除/拖动移动，所有路径做越界校验
const fs = require('fs'); // 文件系统模块：同步读写，笔记本规模小，同步足够简单可靠
const path = require('path'); // 路径模块：拼接与相对路径计算
const { shell } = require('electron'); // electron shell：删除走系统回收站，可恢复

let rootDir = ''; // 当前笔记本根目录的绝对路径，由 init 注入

// 初始化：记录根目录并确保根目录与 assets 附件目录存在
function init(dir) {
  rootDir = path.resolve(dir); // 规范化根目录为绝对路径
  fs.mkdirSync(rootDir, { recursive: true }); // 确保笔记本根目录存在
  fs.mkdirSync(path.join(rootDir, 'assets'), { recursive: true }); // 确保附件目录存在（截图/录屏/剪藏图片都放这里）
  return rootDir; // 回传根目录供调用方使用
}

// 安全校验：把相对路径解析为绝对路径，并确保仍在笔记本根目录内（防路径穿越）
function abs(rel) {
  const p = path.resolve(rootDir, rel || ''); // 解析相对路径为绝对路径
  if (p !== rootDir && !p.startsWith(rootDir + path.sep)) { // 判断是否越出根目录
    throw new Error('路径越界：' + rel); // 越界直接抛错，拒绝操作
  }
  return p; // 返回安全的绝对路径
}

// 把绝对路径转回相对笔记本根目录的相对路径（用于 IPC 返回给渲染层）
function rel(p) {
  return path.relative(rootDir, p).split(path.sep).join('/'); // 统一用正斜杠，方便前端与 md 使用
}

// 过滤文件名中的非法字符（Windows 文件名限制），并去掉首尾空白
function sanitizeName(name) {
  return String(name).replace(/[\\/:*?"<>|]/g, '_').trim(); // 非法字符替换为下划线
}

// 递归扫描目录树：返回 {name, rel, type, children} 嵌套结构；隐藏 assets 附件目录与点开头目录
function listTree(dirRel) {
  const base = dirRel || ''; // 默认从根目录开始扫描
  const entries = fs.readdirSync(abs(base), { withFileTypes: true }); // 读取目录项（含类型信息）
  const nodes = []; // 收集本层节点
  for (const ent of entries) { // 遍历每个目录项
    if (ent.name.startsWith('.')) continue; // 跳过点开头的隐藏目录/文件
    if (!ent.isDirectory() && !ent.name.toLowerCase().endsWith('.md')) continue; // 文件只保留 .md
    if (ent.isDirectory() && ent.name === 'assets' && base === '') continue; // 根目录下的 assets 附件目录不进树（防误删）
    const childRel = base ? base + '/' + ent.name : ent.name; // 拼接子项相对路径
    if (ent.isDirectory()) { // 目录节点：递归扫描子树
      nodes.push({ name: ent.name, rel: childRel, type: 'dir', children: listTree(childRel) }); // 目录带 children
    } else { // 文件节点：叶子
      nodes.push({ name: ent.name, rel: childRel, type: 'file' }); // md 文件无 children
    }
  }
  // 排序：目录在前、文件在后，各自按名称中文排序，树结构稳定
  nodes.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, 'zh') : a.type === 'dir' ? -1 : 1));
  return nodes; // 返回本层节点数组
}

// 读取 md 文件内容（UTF-8 文本）
function readFile(fileRel) {
  return fs.readFileSync(abs(fileRel), 'utf-8'); // 直接读全文，md 文件通常很小
}

// 写入 md 文件内容：自动确保父目录存在（拖动/新建场景）
function writeFile(fileRel, content) {
  const p = abs(fileRel); // 安全解析目标路径
  fs.mkdirSync(path.dirname(p), { recursive: true }); // 确保父目录存在
  fs.writeFileSync(p, content, 'utf-8'); // 写入 UTF-8 文本
  return true; // 返回成功标记
}

// 新建 md 文件：name 为不含扩展名的文件名，dirRel 为所在目录；重名自动加序号
function createFile(dirRel, name) {
  const clean = sanitizeName(name) || '未命名'; // 过滤非法字符，空名兜底
  let fileRel = (dirRel ? dirRel + '/' : '') + clean + '.md'; // 拼接相对路径
  let i = 1; // 重名序号从 1 开始
  while (fs.existsSync(abs(fileRel))) { // 若已存在同名文件
    fileRel = (dirRel ? dirRel + '/' : '') + clean + '-' + i + '.md'; // 追加序号重试
    i++; // 序号递增
  }
  fs.writeFileSync(abs(fileRel), '# ' + clean + '\n\n', 'utf-8'); // 新文件带一级标题开头
  return fileRel; // 返回新文件相对路径，前端据此打开
}

// 新建文件夹：重名自动加序号
function createFolder(dirRel, name) {
  const clean = sanitizeName(name) || '新建文件夹'; // 过滤非法字符
  let folderRel = (dirRel ? dirRel + '/' : '') + clean; // 拼接相对路径
  let i = 1; // 重名序号
  while (fs.existsSync(abs(folderRel))) { // 同名文件夹已存在
    folderRel = (dirRel ? dirRel + '/' : '') + clean + '-' + i; // 追加序号
    i++; // 递增
  }
  fs.mkdirSync(abs(folderRel), { recursive: true }); // 创建文件夹
  return folderRel; // 返回新文件夹相对路径
}

// 重命名：oldRel → 同目录下新名字（newName 只是名字，不含路径）
function rename(oldRel, newName) {
  const clean = sanitizeName(newName); // 过滤非法字符
  if (!clean) throw new Error('名称不能为空'); // 空名拒绝
  const oldAbs = abs(oldRel); // 原路径
  const isDir = fs.statSync(oldAbs).isDirectory(); // 判断是目录还是文件
  let finalName = clean; // 最终名称
  if (!isDir && !finalName.toLowerCase().endsWith('.md')) finalName += '.md'; // 文件自动补 .md 扩展名
  const newRel = rel(path.join(path.dirname(oldAbs), finalName)); // 新相对路径（同目录）
  if (fs.existsSync(abs(newRel))) throw new Error('已存在同名项：' + finalName); // 重名拒绝，避免覆盖
  fs.renameSync(oldAbs, abs(newRel)); // 执行重命名
  return newRel; // 返回新相对路径
}

// 删除：移入系统回收站（可恢复），目录整体移除
async function trash(targetRel) {
  await shell.trashItem(abs(targetRel)); // 调用系统回收站 API
  return true; // 返回成功
}

// 拖动移动：把 srcRel 移动到 destDirRel 目录下；禁止把目录移入自身或其后代
function move(srcRel, destDirRel) {
  const srcAbs = abs(srcRel); // 源绝对路径
  const destDirAbs = abs(destDirRel || ''); // 目标目录绝对路径（空串=根目录）
  if (!fs.statSync(destDirAbs).isDirectory()) throw new Error('目标不是文件夹'); // 目标必须是目录
  if (srcAbs === destDirAbs) return rel(srcAbs); // 移到自己所在目录=无操作
  // 禁止把目录移入自身后代（会造成循环）：目标目录以 源目录+分隔符 开头即非法
  if (destDirAbs.startsWith(srcAbs + path.sep)) throw new Error('不能把文件夹移入它自己的子文件夹');
  const name = path.basename(srcAbs); // 取源名称
  const targetAbs = path.join(destDirAbs, name); // 目标完整路径
  if (fs.existsSync(targetAbs)) throw new Error('目标文件夹已有同名项：' + name); // 重名拒绝
  fs.renameSync(srcAbs, targetAbs); // 同盘移动=重命名，瞬时完成
  return rel(targetAbs); // 返回移动后的相对路径
}

// 生成附件保存路径：assets/前缀-时间戳.扩展名，保证不重名
function newAssetPath(prefix, ext) {
  const ts = new Date(); // 当前时间
  const pad = (n) => String(n).padStart(2, '0'); // 补零函数
  const stamp = ts.getFullYear() + pad(ts.getMonth() + 1) + pad(ts.getDate()) + '-' + pad(ts.getHours()) + pad(ts.getMinutes()) + pad(ts.getSeconds()); // 时间戳到秒
  let name = prefix + '-' + stamp + '.' + ext; // 拼接文件名
  let i = 1; // 同秒多次捕获的重名序号
  while (fs.existsSync(path.join(rootDir, 'assets', name))) { // 若重名
    name = prefix + '-' + stamp + '-' + i + '.' + ext; // 追加序号
    i++; // 递增
  }
  return path.join(rootDir, 'assets', name); // 返回附件绝对路径
}

// 确保"收集箱"日记文件存在并返回相对路径：无打开文件时，捕获内容自动落到 收集箱/当天.md
function ensureInbox() {
  const ts = new Date(); // 当前时间
  const pad = (n) => String(n).padStart(2, '0'); // 补零
  const day = ts.getFullYear() + '-' + pad(ts.getMonth() + 1) + '-' + pad(ts.getDate()); // 当天日期
  const dirRel = '收集箱'; // 收集箱目录名
  fs.mkdirSync(abs(dirRel), { recursive: true }); // 确保目录存在
  const fileRel = dirRel + '/' + day + '.md'; // 当天文件相对路径
  if (!fs.existsSync(abs(fileRel))) { // 文件不存在则创建
    fs.writeFileSync(abs(fileRel), '# ' + day + ' 收集\n\n', 'utf-8'); // 带日期标题
  }
  return fileRel; // 返回收集箱文件相对路径
}

module.exports = { init, abs, rel, listTree, readFile, writeFile, createFile, createFolder, rename, trash, move, newAssetPath, ensureInbox, sanitizeName }; // 导出文件管理接口
