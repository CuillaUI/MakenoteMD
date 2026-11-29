// overlay.js —— 区域选择覆盖层逻辑：显示全屏截图，鼠标拖选矩形，回传选区给主进程
const shot = document.getElementById('shot'); // 全屏截图底图元素
const sel = document.getElementById('sel'); // 选区矩形元素
const sizeTag = document.getElementById('size'); // 尺寸标签元素
const tip = document.getElementById('tip'); // 顶部提示元素

let dragging = false; // 是否正在拖选
let startX = 0; // 拖选起点 x（CSS 像素）
let startY = 0; // 拖选起点 y
let curRect = null; // 当前选区 {x,y,width,height}

// 接收主进程初始化数据：全屏截图与模式
window.api.onOverlayInit((data) => { // 订阅 overlay-init
  shot.src = data.image; // 设置底图为全屏截图 dataURL
  tip.textContent = data.mode === 'record' ? '拖动选择录制区域，Esc 取消' : '拖动选择截图区域，Esc 取消'; // 按模式切换提示文案
});

// 根据两点计算规范化矩形（处理反向拖动）
function normRect(x1, y1, x2, y2) {
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) }; // 左上角+宽高
}

// 绘制选区矩形与尺寸标签
function drawRect(r) {
  sel.style.display = 'block'; // 显示选区
  sel.style.left = r.x + 'px'; // 定位左边
  sel.style.top = r.y + 'px'; // 定位上边
  sel.style.width = r.width + 'px'; // 设置宽
  sel.style.height = r.height + 'px'; // 设置高
  sizeTag.style.display = 'block'; // 显示尺寸标签
  sizeTag.textContent = r.width + ' × ' + r.height; // 尺寸文本
  sizeTag.style.left = r.x + 'px'; // 标签对齐选区左边
  sizeTag.style.top = Math.max(0, r.y - 26) + 'px'; // 标签在选区上方（贴顶时放下边）
  if (r.y - 26 < 0) sizeTag.style.top = (r.y + r.height + 4) + 'px'; // 顶部空间不足放选区下方
}

// 鼠标按下：开始拖选
document.addEventListener('mousedown', (e) => { // 监听按下
  if (e.button !== 0) { window.api.overlayDone(null); return; } // 非左键=取消
  dragging = true; // 置拖选状态
  startX = e.clientX; // 记录起点 x
  startY = e.clientY; // 记录起点 y
  curRect = { x: startX, y: startY, width: 0, height: 0 }; // 初始化选区
});

// 鼠标移动：更新选区
document.addEventListener('mousemove', (e) => { // 监听移动
  if (!dragging) return; // 未拖选忽略
  curRect = normRect(startX, startY, e.clientX, e.clientY); // 计算规范化矩形
  drawRect(curRect); // 绘制
});

// 鼠标松开：完成选择（太小视为误触取消）
document.addEventListener('mouseup', (e) => { // 监听松开
  if (!dragging) return; // 未拖选忽略
  dragging = false; // 清拖选状态
  const r = normRect(startX, startY, e.clientX, e.clientY); // 最终矩形
  if (r.width < 5 || r.height < 5) { window.api.overlayDone(null); return; } // 小于 5px 视为取消
  window.api.overlayDone(r); // 回传选区给主进程
});

// Esc 取消选择
document.addEventListener('keydown', (e) => { // 监听按键
  if (e.key === 'Escape') window.api.overlayDone(null); // Esc 回传 null
});

// 通知主进程覆盖层已就绪，请求初始化数据
window.api.overlayReady(); // 发送就绪事件
