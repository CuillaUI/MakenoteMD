// record.js —— 区域录屏管理模块：隐藏录制窗口（MediaRecorder 录 webm）+ 置顶状态条（红点计时/停止按钮）
const path = require('path'); // 路径模块：定位录制页与状态条页
const fs = require('fs'); // 文件系统：保存录屏视频
const { BrowserWindow, screen, ipcMain } = require('electron'); // electron 窗口/屏幕/IPC
const store = require('./store'); // 笔记本文件管理：生成附件路径

let recorderWin = null; // 隐藏录制窗口（承载 getUserMedia + MediaRecorder）
let statusWin = null; // 录制状态条窗口（红点+计时+停止）
let recording = false; // 是否正在录制（快捷键据此切换 开始/停止）
let finishCb = null; // 本次录制完成回调：({absPath, relPath}) => void

// 是否正在录制
function isRecording() { return recording; } // 供主流程查询状态

// 开始录制：rect 为 CSS 像素选区，session 来自 capture.grabPrimary（含 sourceId/缩放/屏幕尺寸）
function start(rect, session, onFinish) {
  if (recording) return; // 已在录制则忽略
  recording = true; // 置录制状态
  finishCb = onFinish; // 记录完成回调
  // 创建隐藏录制窗口：不显示，只跑采集逻辑
  recorderWin = new BrowserWindow({
    show: false, // 隐藏窗口
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } // 禁止后台节流，保证隐藏窗口帧率
  });
  recorderWin.loadFile(path.join(__dirname, '..', 'renderer', 'recorder.html')); // 加载录制页
  // 录制页就绪后下发采集参数
  ipcMain.once('recorder-ready', () => { // 本次会话的就绪事件
    if (recorderWin) recorderWin.webContents.send('record-start', { // 发送采集参数
      sourceId: session.sourceId, // 屏幕捕获源 id
      rect, // CSS 像素选区
      scaleFactor: session.scaleFactor, // DPI 系数
      displaySize: session.displaySize // 屏幕逻辑尺寸
    });
  });
  // 录制数据回传：保存 webm 并收尾
  ipcMain.once('record-data', (e, buf) => { // 接收录制完成的字节
    const absPath = store.newAssetPath('录屏', 'webm'); // 生成附件路径
    try { // 保存可能失败（磁盘满等）
      fs.writeFileSync(absPath, Buffer.from(buf)); // ArrayBuffer→Buffer 写盘
      if (finishCb) finishCb({ absPath, relPath: store.rel(absPath) }); // 回调主流程插入 md
    } catch (err) { // 保存失败
      if (finishCb) finishCb({ error: '录屏保存失败：' + err.message }); // 回调错误
    }
    cleanup(); // 关闭所有录制相关窗口
  });
  // 录制页报告错误（如采集被拒绝）
  ipcMain.once('record-error', (e, msg) => { // 接收错误
    if (finishCb) finishCb({ error: '录屏失败：' + msg }); // 回调错误
    cleanup(); // 收尾
  });
  // 状态条停止按钮请求停止
  ipcMain.once('record-stop-request', () => { stop(); }); // 转调 stop
  // 创建状态条窗口：主屏右上角，置顶小窗
  const d = screen.getPrimaryDisplay(); // 主显示器
  statusWin = new BrowserWindow({
    width: 230, height: 52, // 状态条尺寸
    x: d.workArea.x + d.workArea.width - 240, y: d.workArea.y + 8, // 定位右上角
    frame: false, resizable: false, alwaysOnTop: true, skipTaskbar: true, transparent: true, // 无边框置顶透明
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, nodeIntegration: false } // 安全加载
  });
  statusWin.loadFile(path.join(__dirname, '..', 'renderer', 'status.html')); // 加载状态条页
  statusWin.setAlwaysOnTop(true, 'screen-saver'); // 屏保级置顶
  statusWin.setContentProtection(true); // 内容保护：状态条用户可见但被屏幕捕获排除（不进录屏画面）
}

// 停止录制：通知录制页结束 MediaRecorder，数据经 record-data 回传
function stop() {
  if (!recording) return; // 未在录制忽略
  recording = false; // 先清状态，允许下次立即开始
  if (recorderWin) recorderWin.webContents.send('record-stop'); // 通知录制页停止
}

// 收尾：关闭录制窗口与状态条，清理监听
function cleanup() {
  recording = false; // 确保状态复位
  ipcMain.removeAllListeners('recorder-ready'); // 清理就绪监听
  ipcMain.removeAllListeners('record-data'); // 清理数据监听
  ipcMain.removeAllListeners('record-error'); // 清理错误监听
  ipcMain.removeAllListeners('record-stop-request'); // 清理停止请求监听
  if (recorderWin) { const w = recorderWin; recorderWin = null; w.close(); } // 关录制窗口
  if (statusWin) { const w = statusWin; statusWin = null; w.close(); } // 关状态条
  finishCb = null; // 清空回调
}

module.exports = { start, stop, isRecording }; // 导出录屏控制接口
