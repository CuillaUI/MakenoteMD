// capture.js —— 截图与区域选择模块：desktopCapturer 抓全屏，透明覆盖层让用户拖选区域，裁剪保存 PNG
const path = require('path'); // 路径模块：定位覆盖层页面
const fs = require('fs'); // 文件系统：保存截图
const { BrowserWindow, desktopCapturer, screen, nativeImage, ipcMain, clipboard } = require('electron'); // electron 窗口/抓屏/屏幕/图像/IPC/剪贴板
const store = require('./store'); // 笔记本文件管理：生成附件路径

let overlayWin = null; // 当前区域选择覆盖层窗口（同一时刻只允许一个）
let pending = null; // 当前选择会话：{mode, onDone, fullDataURL, scaleFactor}

// 获取主屏幕的抓屏源与全屏截图 dataURL
// ponytail: 仅支持主显示器；升级路径=遍历 screen.getAllDisplays() 为每屏建覆盖层
async function grabPrimary() {
  const display = screen.getPrimaryDisplay(); // 取主显示器
  const sf = display.scaleFactor; // DPI 缩放系数（CSS 像素→物理像素）
  const size = display.size; // 主屏逻辑尺寸（DIP）
  const sources = await desktopCapturer.getSources({ // 抓取屏幕源
    types: ['screen'], // 只要屏幕不要窗口
    thumbnailSize: { width: Math.round(size.width * sf), height: Math.round(size.height * sf) } // 缩略图直接要物理分辨率，保证截图清晰
  });
  // 匹配主屏对应的源：display_id 与主屏 id 一致；匹配不到取第一个兜底
  const src = sources.find((s) => String(s.display_id) === String(display.id)) || sources[0];
  if (!src) throw new Error('未找到可用的屏幕捕获源'); // 无源兜底
  return { sourceId: src.id, fullDataURL: src.thumbnail.toDataURL(), scaleFactor: sf, displaySize: size, displayId: display.id }; // 返回抓屏结果
}

// 打开区域选择覆盖层：mode='shot'|'record'，选完回调 onDone(rect|null)，rect 为 CSS 像素 {x,y,width,height}
async function startOverlay(mode, onDone) {
  // 残留覆盖层清理：窗口已销毁或不可见时先复位，避免后续截图被静默吞掉
  if (overlayWin) {
    if (overlayWin.isDestroyed() || !overlayWin.isVisible()) { closeOverlay(); } // 残留/不可见则清理
    else { overlayWin.focus(); return; } // 真正在用的覆盖层只聚焦，不重复创建
  }
  if (pending) { ipcMain.removeAllListeners('overlay-ready'); ipcMain.removeAllListeners('overlay-done'); pending = null; } // 会话残留一并清理
  const grab = await grabPrimary(); // 先抓全屏（覆盖层打开前抓，避免把覆盖层自己截进去）
  pending = { mode, onDone, ...grab }; // 记录会话上下文
  overlayWin = new BrowserWindow({ // 创建覆盖层窗口
    fullscreen: true, // 全屏覆盖主屏
    transparent: true, // 透明背景（未选区域半透明遮罩由页面绘制）
    frame: false, // 无边框
    alwaysOnTop: true, // 置顶盖住所有窗口
    skipTaskbar: true, // 不占任务栏
    resizable: false, // 禁止调整大小
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, nodeIntegration: false } // 安全加载 preload
  });
  overlayWin.loadFile(path.join(__dirname, '..', 'renderer', 'overlay.html')); // 加载区域选择页面
  overlayWin.setAlwaysOnTop(true, 'screen-saver'); // 提升到屏保级置顶，确保盖住全屏应用
  // 覆盖层就绪后把全屏截图与模式发过去（dataURL 太大不适合放 URL 参数）
  ipcMain.once('overlay-ready', () => { // 只监听本次会话的就绪事件
    if (overlayWin) overlayWin.webContents.send('overlay-init', { mode, image: grab.fullDataURL, width: grab.displaySize.width, height: grab.displaySize.height }); // 发送初始化数据
  });
  // 选择完成：rect 为 null 表示取消
  ipcMain.once('overlay-done', (e, rect) => { // 只监听本次会话的完成事件
    const session = pending; // 取会话上下文
    closeOverlay(); // 先关覆盖层（避免残留遮罩）
    if (session && session.onDone) session.onDone(rect, session); // 回调主流程处理
  });
  overlayWin.on('closed', () => { // 窗口销毁（含外部关闭）清理引用与会话
    overlayWin = null; // 清窗口引用
    if (pending) { // 会话仍挂起说明窗口被外部关闭（非正常选择完成）
      ipcMain.removeAllListeners('overlay-ready'); // 清理就绪监听，防止下次捕获触发陈旧回调
      ipcMain.removeAllListeners('overlay-done'); // 清理完成监听
      pending = null; // 清空会话
    }
  });
}

// 关闭覆盖层并清理会话监听
function closeOverlay() {
  ipcMain.removeAllListeners('overlay-ready'); // 移除就绪监听
  ipcMain.removeAllListeners('overlay-done'); // 移除完成监听
  if (overlayWin) { const w = overlayWin; overlayWin = null; w.close(); } // 关闭窗口
  pending = null; // 清空会话
}

// 按选择区域裁剪全屏截图并保存为 PNG 附件，返回 {absPath, relPath}
function saveShot(rect, session) {
  const sf = session.scaleFactor; // DPI 系数
  const img = nativeImage.createFromDataURL(session.fullDataURL); // 从 dataURL 还原全屏图像
  // CSS 像素矩形换算为物理像素裁剪区域（四舍五入避免亚像素）
  const crop = { x: Math.round(rect.x * sf), y: Math.round(rect.y * sf), width: Math.round(rect.width * sf), height: Math.round(rect.height * sf) };
  const cropped = img.crop(crop); // 裁剪选区
  const absPath = store.newAssetPath('截图', 'png'); // 生成不重名的附件路径
  fs.writeFileSync(absPath, cropped.toPNG()); // 保存 PNG
  clipboard.writeImage(cropped); // 同时写入系统剪贴板（可手动粘贴到任意程序，符合截图工具通用预期）
  return { absPath, relPath: store.rel(absPath) }; // 返回绝对与相对路径
}

module.exports = { startOverlay, saveShot, grabPrimary }; // 导出截图与区域选择接口
