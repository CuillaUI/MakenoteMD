// recorder.js —— 隐藏录制页逻辑：desktop 采集全屏流 → canvas 裁剪选区 → MediaRecorder 录 webm → 回传字节
const video = document.getElementById('src'); // 采集源 video 元素
const canvas = document.getElementById('crop'); // 裁剪画布
const ctx = canvas.getContext('2d'); // 2D 绘图上下文

let mediaRecorder = null; // MediaRecorder 实例
let chunks = []; // 录制数据分片
let rafId = 0; // requestAnimationFrame 句柄
let captureStream = null; // 采集到的原始媒体流（停止时释放）

// 选择浏览器支持的 webm 编码（优先 VP9+Opus，回退 VP8，再回退默认）
function pickMime() {
  const candidates = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']; // 候选编码
  for (const m of candidates) if (MediaRecorder.isTypeSupported(m)) return m; // 取第一个支持的
  return ''; // 都不支持则用浏览器默认
}

// 开始采集与录制：params={sourceId, rect, scaleFactor, displaySize}
async function startCapture(params) {
  const sf = params.scaleFactor; // DPI 系数
  const physW = Math.round(params.displaySize.width * sf); // 全屏物理宽
  const physH = Math.round(params.displaySize.height * sf); // 全屏物理高
  const videoConstraints = { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: params.sourceId, minWidth: physW, maxWidth: physW, minHeight: physH, maxHeight: physH } }; // desktop 采集约束（物理分辨率）
  let stream = null; // 采集流
  try { // 先尝试带系统声音（Windows desktop 音频=系统回环）
    stream = await navigator.mediaDevices.getUserMedia({ audio: { mandatory: { chromeMediaSource: 'desktop' } }, video: videoConstraints }); // 音视频一起采集
  } catch (e) { // 音频采集失败（部分环境不支持回环）
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: videoConstraints }); // 回退纯画面
  }
  captureStream = stream; // 记录原始流
  video.srcObject = stream; // 绑定到 video
  await video.play(); // 开始播放（muted 自动播放策略允许）
  // 画布尺寸=选区物理像素
  canvas.width = Math.round(params.rect.width * sf); // 画布宽
  canvas.height = Math.round(params.rect.height * sf); // 画布高
  const sx = Math.round(params.rect.x * sf); // 裁剪源 x
  const sy = Math.round(params.rect.y * sf); // 裁剪源 y
  // 每帧把全屏画面的选区部分画到画布
  function drawLoop() { // 帧循环
    ctx.drawImage(video, sx, sy, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height); // 裁剪绘制
    rafId = requestAnimationFrame(drawLoop); // 下一帧
  }
  drawLoop(); // 启动帧循环
  // 画布流（30fps）+ 原始音频轨合成录制流
  const outStream = canvas.captureStream(30); // 画布视频流
  for (const t of stream.getAudioTracks()) outStream.addTrack(t); // 附加系统声音轨（若有）
  const mime = pickMime(); // 选编码
  chunks = []; // 清空分片
  mediaRecorder = new MediaRecorder(outStream, mime ? { mimeType: mime, videoBitsPerSecond: 4000000 } : { videoBitsPerSecond: 4000000 }); // 创建录制器（4Mbps 码率）
  mediaRecorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); }; // 收集分片
  mediaRecorder.onstop = async () => { // 录制停止
    cancelAnimationFrame(rafId); // 停帧循环
    const blob = new Blob(chunks, { type: mime || 'video/webm' }); // 合并为完整 webm
    const buf = await blob.arrayBuffer(); // 转字节
    window.api.recordData(buf); // 回传主进程保存
    if (captureStream) captureStream.getTracks().forEach((t) => t.stop()); // 释放采集设备
  };
  mediaRecorder.start(1000); // 每秒一个分片，长录制内存平稳
}

// 订阅主进程的开始指令
window.api.onRecordStart((params) => { // 收到采集参数
  startCapture(params).catch((e) => window.api.recordError(e.message || String(e))); // 启动失败上报
});

// 订阅主进程的停止指令
window.api.onRecordStop(() => { // 收到停止
  if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop(); // 停止录制（触发 onstop 回传）
});

// 通知主进程录制页就绪
window.api.recorderReady(); // 发送就绪事件
