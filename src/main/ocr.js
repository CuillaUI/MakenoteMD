// ocr.js —— OCR 能力模块：图片走 Windows 原生 OCR（ocr.ps1），视频走 ffmpeg 抽帧后逐帧 OCR 去重合并
const path = require('path'); // 路径模块：拼接脚本与临时目录
const fs = require('fs'); // 文件系统：读写临时帧文件
const os = require('os'); // 系统模块：获取临时目录
const { spawn } = require('child_process'); // 子进程：调用 powershell 与 ffmpeg

// 清理 OCR 文本：Windows OCR 会在汉字之间、数字之间插空格（"世 界"/"1 23"），去掉这些噪声空格还原正常阅读
function cleanOcrText(t) {
  return String(t || '')
    .replace(/(?<=[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]) (?=[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef])/g, '') // 仅删两侧都是 CJK 的空格，保留中英文之间的正常空格
    .replace(/(?<=\d) (?=\d)/g, ''); // 删数字之间的分割噪声空格（"1 23"→"123"）
}

// 调用 ocr.ps1 识别单张图片，返回 Promise<{ok, text|error}>
function ocrImage(imageAbsPath) {
  return new Promise((resolve) => { // 包装子进程为 Promise
    const script = path.join(__dirname, 'ocr.ps1'); // OCR 脚本与本文件同目录
    // 用 Windows PowerShell 5.1 执行脚本（WinRT OCR 在 PS5.1 下最稳）
    const ps = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, imageAbsPath], { windowsHide: true });
    let out = ''; // 收集标准输出
    let err = ''; // 收集标准错误
    ps.stdout.on('data', (d) => { out += d.toString('utf-8'); }); // 追加输出
    ps.stderr.on('data', (d) => { err += d.toString('utf-8'); }); // 追加错误
    ps.on('error', (e) => resolve({ ok: false, error: '无法启动 PowerShell：' + e.message })); // 进程启动失败
    ps.on('close', () => { // 进程结束
      try { // 尝试解析 JSON 结果
        const lines = out.trim().split('\n'); // 按行拆分
        const jsonLine = lines[lines.length - 1]; // 最后一行是 JSON（前面可能有警告）
        const parsed = JSON.parse(jsonLine); // 解析并返回
        if (parsed.ok) parsed.text = cleanOcrText(parsed.text); // 成功结果清理汉字间空格
        resolve(parsed); // 返回结果
      } catch (e) { // 解析失败说明脚本异常
        resolve({ ok: false, error: 'OCR 输出解析失败：' + (err || out || e.message).slice(0, 300) }); // 返回错误详情
      }
    });
  });
}

// 执行 ffmpeg 命令，返回 Promise（失败时带 stderr 信息）
function runFfmpeg(args) {
  return new Promise((resolve, reject) => { // 包装子进程
    const ff = spawn('ffmpeg', args, { windowsHide: true }); // 使用系统 PATH 中的 ffmpeg（用户机器已安装）
    let err = ''; // 收集错误输出
    ff.stderr.on('data', (d) => { err += d.toString('utf-8'); }); // ffmpeg 日志走 stderr
    ff.on('error', () => reject(new Error('未找到 ffmpeg，请安装并加入 PATH（winget install Gyan.FFmpeg）'))); // 未安装提示
    ff.on('close', (code) => { // 进程结束
      if (code === 0) resolve(); // 成功
      else reject(new Error('ffmpeg 失败(code ' + code + ')：' + err.slice(-300))); // 失败带尾部日志
    });
  });
}

// 视频画面文字提取：每秒抽 1 帧（最多 300 帧≈5 分钟），逐帧 OCR，相邻重复去重后合并
// ponytail: 上限 300 帧、相邻精确去重；升级路径=场景切换检测抽帧 + 相似度去重 + 分段进度回报
async function ocrVideo(videoAbsPath) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'makenote-ocr-')); // 创建独立临时目录存放帧图
  try { // 确保最终清理临时目录
    // 抽帧：fps=1 每秒一帧；宽度超 1280 等比缩小（提速且避开 OCR 像素上限）；-frames:v 300 封顶
    await runFfmpeg(['-i', videoAbsPath, '-vf', "fps=1,scale='min(1280,iw)':-2", '-frames:v', '300', '-q:v', '2', path.join(tmp, 'f-%04d.jpg')]);
    const frames = fs.readdirSync(tmp).filter((f) => f.endsWith('.jpg')).sort(); // 列出帧文件并按序号排序
    if (!frames.length) return { ok: false, error: '未能从视频抽取任何画面' }; // 空视频兜底
    const parts = []; // 收集去重后的文本段
    let prev = ''; // 上一帧文本，用于相邻去重
    for (const f of frames) { // 逐帧处理
      const r = await ocrImage(path.join(tmp, f)); // 单帧 OCR
      if (!r.ok) continue; // 单帧失败跳过不中断整体
      const text = (r.text || '').trim(); // 去首尾空白
      if (!text || text === prev) continue; // 空文本或与上一帧完全相同则跳过（录屏文字变化慢，大量重复）
      parts.push(text); // 保留新出现的文本
      prev = text; // 更新上一帧
    }
    if (!parts.length) return { ok: true, text: '' }; // 全程无文字也是合法结果
    return { ok: true, text: parts.join('\n\n') }; // 段落合并返回
  } finally { // 无论成败
    fs.rmSync(tmp, { recursive: true, force: true }); // 清理临时帧目录
  }
}

// 从视频提取音轨并按段切片为 16k 单声道 mp3（每段 4 分钟），返回音频分片路径数组
async function extractAudio(videoAbsPath) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'makenote-asr-')); // 独立临时目录
  const out = path.join(tmp, 'audio-%03d.mp3'); // 分片命名模板（ffmpeg 自动编号）
  // 240 秒一段：单次转写上限 5 分钟，留 1 分钟余量；Base64 后体积也远小于 10MB 限制
  await runFfmpeg(['-i', videoAbsPath, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '64k', '-f', 'segment', '-segment_time', '240', '-reset_timestamps', '1', '-y', out]); // 去视频流、单声道、16k、切段
  const files = fs.readdirSync(tmp).filter((f) => f.endsWith('.mp3')).sort().map((f) => path.join(tmp, f)); // 收集分片（编号排序保证顺序）
  if (!files.length) throw new Error('视频中没有可转写的音轨'); // 无音轨明确报错
  return files; // 返回分片路径数组（调用方用完后负责清理所在目录）
}

// 远程/内联图片 OCR：先下载到临时文件再识别（剪藏来的图片都是远程 URL，必须支持）
async function ocrImageUrl(url) {
  if (!/^(https?:|data:)/i.test(url)) return { ok: false, error: '不是可识别的图片地址' }; // 只接受 http(s)/data
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'makenote-ocrurl-')); // 独立临时目录
  try { // 确保临时文件清理
    let resp; // 响应
    try { // 下载可能失败（网络、目标防盗链）
      resp = await fetch(url, { signal: AbortSignal.timeout(20000) }); // 支持 http 与 data: URL
    } catch (e) { // 网络层失败
      return { ok: false, error: '下载图片失败：' + e.message }; // 返回失败
    }
    if (!resp.ok) return { ok: false, error: '下载图片失败 HTTP ' + resp.status }; // 非 2xx
    const buf = Buffer.from(await resp.arrayBuffer()); // 读字节
    if (!buf.length) return { ok: false, error: '图片内容为空' }; // 空内容兜底
    const file = path.join(tmp, 'image'); // 临时文件名（内容按字节识别，扩展名无所谓）
    fs.writeFileSync(file, buf); // 落盘
    return await ocrImage(file); // 复用本地 OCR 流程
  } finally { // 无论成败
    fs.rmSync(tmp, { recursive: true, force: true }); // 清理临时目录
  }
}

module.exports = { ocrImage, ocrImageUrl, ocrVideo, extractAudio }; // 导出 OCR 与音频提取接口
