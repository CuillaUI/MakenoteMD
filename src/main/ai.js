// ai.js —— AI 能力模块：中英互译（chat/completions）与视频语音转写（audio/transcriptions），走用户配置的 OpenAI 兼容 API
const fs = require('fs'); // 文件系统：读取待转写的音频文件
const path = require('path'); // 路径模块：取文件名
const classifyRef = require('./classify'); // 复用类别表与类别校验（AI 分类只允许内置类别）

// 读取 API 配置并校验密钥（密钥只从本机 settings 读取，绝不打印到日志）
function requireApi(settings) {
  const api = settings.api || {}; // 取 API 配置节
  if (!api.apiKey || !api.apiKey.trim()) throw new Error('尚未配置 API 密钥：请打开设置页填写 OpenAI 兼容服务的 Key'); // 未配置给出明确指引
  if (!api.baseUrl || !api.baseUrl.trim()) throw new Error('尚未配置 API 地址：请打开设置页填写 baseUrl'); // 地址缺失同样指引
  return { base: api.baseUrl.trim().replace(/\/+$/, ''), key: api.apiKey.trim(), model: api.model || 'qwen-plus', asrModel: api.asrModel || 'qwen-audio-3.0-asr-flash' }; // 规范化配置（去掉 baseUrl 尾部斜杠）
}

// 中英互译（API 通道）：自动判断方向（中文→英文，英文→中文），只返回译文
async function translateApi(settings, text) {
  const cfg = requireApi(settings); // 校验并取配置
  const resp = await fetch(cfg.base + '/chat/completions', { // 调用对话补全接口
    method: 'POST', // POST 请求
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.key }, // JSON 体 + Bearer 鉴权
    signal: AbortSignal.timeout(60000), // 60 秒超时保护
    body: JSON.stringify({ // 请求体
      model: cfg.model, // 用户配置的翻译模型
      messages: [ // 消息列表
        { role: 'system', content: '你是翻译引擎。把用户给的中文翻译成英文，英文翻译成中文；其他语言翻译成中文。只输出译文本身，不要解释，保留原文的换行与列表格式。' }, // 系统提示约束输出
        { role: 'user', content: text } // 待翻译文本
      ],
      temperature: 0.2 // 低温度保证译文稳定
    })
  });
  if (!resp.ok) { // HTTP 非 2xx
    const body = await resp.text().catch(() => ''); // 读取错误体（可能为空）
    throw new Error('翻译接口 HTTP ' + resp.status + '：' + body.slice(0, 200)); // 抛出带状态码的错误
  }
  const data = await resp.json(); // 解析响应 JSON
  const out = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content; // 取译文内容
  if (!out) throw new Error('翻译接口返回为空：' + JSON.stringify(data).slice(0, 200)); // 空结果兜底
  return out.trim(); // 返回去首尾空白的译文
}

// 判断是否阿里云百炼：兼容模式地址（含 aliyuncs.com 与 compatible-mode）没有 /audio/transcriptions，必须走原生接口
function isBailian(base) {
  return /aliyuncs\.com/i.test(base) && /compatible-mode/i.test(base); // 百炼业务空间域名 + 兼容前缀
}

// 换出百炼转写失败的常见原因（404 多为该空间没有这个模型，400 空体多为无语音或格式不符）
function bailianTranscribeError(status, text) {
  if (status === 404 && /Model not exist|model_not_found/i.test(text)) { // 空间未开通该转写模型
    return '转写失败：当前百炼空间不支持模型（' + text.slice(0, 160).replace(/\s+/g, ' ') + '）。可用 qwen-audio-3.0-asr-flash，或在百炼控制台开通该模型'; // 给出可用模型
  }
  if (status === 400 && (!text.trim() || text.trim() === '{}')) { // 400 且响应体被网关清空
    return '转写失败：音频中没有可识别的人声，或音频格式/采样率不符（HTTP 400）'; // 静音/格式问题提示
  }
  return '转写接口 HTTP ' + status + '：' + text.slice(0, 200); // 其它错误原样带出
}

// 语音转写：百炼走 DashScope 原生多模态接口，其它 OpenAI 兼容服务走 multipart /audio/transcriptions，返回识别文本
async function transcribe(settings, audioAbsPath) {
  const cfg = requireApi(settings); // 校验并取配置
  const buf = fs.readFileSync(audioAbsPath); // 读取音频字节
  const ext = (path.extname(audioAbsPath).slice(1) || 'mp3').toLowerCase(); // 音频格式（决定 Data URI 的 MIME 与 parameters.format）
  const mime = ext === 'mp3' ? 'audio/mp3' : 'audio/' + ext; // 常见音频 MIME
  if (isBailian(cfg.base)) { // 百炼：兼容层没有 /audio/transcriptions（会返回 404 Api not found）
    const host = cfg.base.split('/compatible-mode')[0]; // 取业务空间域名（token-plan 或 dashscope 均可）
    const uri = 'data:' + mime + ';base64,' + buf.toString('base64'); // 音频转 Data URI（百炼接受公网 URL 或 Base64）
    const isQwen3 = /^qwen3-asr/i.test(cfg.asrModel); // qwen3-asr 系列用 audio 字段，qwen-audio 3.x 系列用 input_audio 字段
    const content = isQwen3 ? [{ audio: uri }] : [{ type: 'input_audio', input_audio: { data: uri } }]; // 按模型选消息形态
    const parameters = isQwen3 ? { asr_options: { enable_itn: false } } : { format: ext }; // qwen-audio 3.x 必须带 format
    const resp = await fetch(host + '/api/v1/services/aigc/multimodal-generation/generation', { // 原生多模态接口
      method: 'POST', // POST JSON
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.key }, // JSON 体 + Bearer 鉴权
      signal: AbortSignal.timeout(300000), // 5 分钟超时（单段音频不超过 5 分钟）
      body: JSON.stringify({ model: cfg.asrModel, input: { messages: [{ role: 'user', content }] }, parameters }) // 请求体
    });
    const text = await resp.text(); // 先取原始响应（错误体也在这里）
    if (!resp.ok) throw new Error(bailianTranscribeError(resp.status, text)); // 转成可诊断的中文错误
    const data = JSON.parse(text); // 解析成功响应
    const out = data.text || (data.output && data.output.sentence && data.output.sentence.text); // 取全文（兼容两种返回结构）
    if (out === undefined) throw new Error('转写接口返回异常：' + text.slice(0, 200)); // 缺文本字段兜底
    return String(out).trim(); // 返回识别文本
  }
  const form = new FormData(); // Node 22 原生 FormData，无需第三方依赖
  form.append('file', new Blob([buf], { type: mime }), path.basename(audioAbsPath)); // 音频文件字段
  form.append('model', cfg.asrModel); // 转写模型字段
  const resp = await fetch(cfg.base + '/audio/transcriptions', { // 其它 OpenAI 兼容服务：标准转写接口
    method: 'POST', // POST multipart
    headers: { Authorization: 'Bearer ' + cfg.key }, // 鉴权头（Content-Type 由 FormData 自动设置边界）
    signal: AbortSignal.timeout(300000), // 5 分钟超时（长音频转写较慢）
    body: form // multipart 请求体
  });
  if (!resp.ok) { // HTTP 非 2xx
    const body = await resp.text().catch(() => ''); // 读取错误体
    throw new Error('转写接口 HTTP ' + resp.status + '：' + body.slice(0, 200) + '（请确认设置页的转写模型名被该服务支持）'); // 带指引的错误
  }
  const data = await resp.json(); // 解析响应
  if (!data.text && data.text !== '') throw new Error('转写接口返回异常：' + JSON.stringify(data).slice(0, 200)); // 缺 text 字段兜底
  return (data.text || '').trim(); // 返回识别文本
}

// 规范化模型列表：兼容 OpenAI 的 data[].id 与少数服务的 models[]/name 字段，去重排序（纯函数，便于单测）
function normalizeModels(data) {
  const list = (data && (data.data || data.models || data.result || [])) || []; // 取出模型数组（多字段兼容）
  const ids = list.map((m) => (typeof m === 'string' ? m : (m && (m.id || m.model || m.name)) || '')); // 提取模型标识（兼容字符串数组）
  const uniq = [...new Set(ids.filter((x) => x && String(x).trim()))].map((x) => String(x).trim()); // 去空去重
  return uniq.sort((a, b) => a.localeCompare(b)); // 按名称排序，便于下拉查找
}

// 获取服务当前可用模型列表：OpenAI 兼容 GET /models
async function listModels(apiCfg) {
  const api = apiCfg || {}; // 传入的是未保存的临时配置（设置页里 key 可能还没保存）
  if (!api.apiKey || !api.apiKey.trim()) throw new Error('请先填写 API 密钥'); // 无 key 无法鉴权
  if (!api.baseUrl || !api.baseUrl.trim()) throw new Error('请先填写 API 地址'); // 无地址无法定位服务
  const base = api.baseUrl.trim().replace(/\/+$/, ''); // 去掉尾部斜杠
  let resp; // 响应对象（网络异常要单独给中文提示）
  try { // fetch 在网络不可达时只抛 "fetch failed"，对用户不友好
    resp = await fetch(base + '/models', { // 标准模型列表接口
      headers: { Authorization: 'Bearer ' + api.apiKey.trim() }, // Bearer 鉴权
      signal: AbortSignal.timeout(20000) // 20 秒超时
    });
  } catch (e) { // 网络层失败（地址错、无网络、超时）
    throw new Error('无法连接到 API 地址 ' + base + '：' + (e.message || '网络错误')); // 明确告知地址不可达
  }
  if (!resp.ok) { // HTTP 非 2xx（多为 key 错误或地址错误）
    const text = await resp.text().catch(() => ''); // 读取错误体
    throw new Error('获取模型列表 HTTP ' + resp.status + '：' + text.slice(0, 200)); // 带状态码与片段
  }
  const models = normalizeModels(await resp.json()); // 解析并规范化
  if (!models.length) throw new Error('该服务未返回任何模型'); // 空列表明确提示
  return models; // 返回模型 id 数组
}

// 判断翻译目标语言：汉字数量多于拉丁字母则译成英文，否则译成简体中文（纯函数，便于单测）
function detectTargetLang(text) {
  const s = String(text || ''); // 统一转字符串
  const cjk = (s.match(/[\u4e00-\u9fff]/g) || []).length; // 统计汉字个数
  const latin = (s.match(/[A-Za-z]/g) || []).length; // 统计拉丁字母个数
  return cjk > latin ? 'en' : 'zh-Hans'; // 中文占优→译英；否则→译中
}

// 按行与句子切分文本，保证每段不超过上限（免费接口有单次查询长度限制；纯函数便于单测）
function splitText(text, max) {
  const limit = max || 450; // 单段上限（MyMemory 单次查询约 500 字符，留余量）
  const lines = String(text || '').split('\n'); // 先按行切
  const out = []; // 结果段
  for (const line of lines) { // 逐行处理
    if (!line) { out.push(''); continue; } // 空行原样保留（维持段落结构）
    if (line.length <= limit) { out.push(line); continue; } // 不超限直接一段
    let buf = ''; // 累加缓冲
    for (const seg of line.split(/(?<=[.!?。！？；;])/)) { // 超长行按句末标点切
      if (buf && (buf + seg).length > limit) { out.push(buf); buf = seg; } // 超限则先落盘再续
      else buf += seg; // 未超限继续累加
    }
    if (buf) out.push(buf); // 收尾
  }
  return out; // 返回分段数组
}

// 免费翻译通道：MyMemory 公共接口（无需 API Key，国内可直连，匿名每日有额度）
// 注：微软 Edge 的免费翻译令牌端点（edge.microsoft.com/translate/auth）已被微软下线返回 404，
// Bing 网页翻译接口亦返回空响应，故免费通道改用实测可用的 MyMemory。
async function translateFree(text) {
  const to = detectTargetLang(text); // 自动判断目标语言（en / zh-Hans）
  const langpair = to === 'en' ? 'zh-CN|en' : 'en|zh-CN'; // 免费接口要求的语言对格式
  const parts = splitText(text); // 分段避免超长
  const results = []; // 收集译文段
  for (const part of parts) { // 逐段请求（串行避免限流）
    if (!part.trim()) { results.push(part); continue; } // 空段原样保留
    const url = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(part) + '&langpair=' + encodeURIComponent(langpair); // 拼接请求
    let resp; // 响应
    try { // 网络异常单独提示
      resp = await fetch(url, { signal: AbortSignal.timeout(20000) }); // 20 秒超时
    } catch (e) { // 网络不可达
      throw new Error('免费翻译连接失败：' + e.message + '，请改用 API 通道'); // 引导切换
    }
    if (!resp.ok) throw new Error('免费翻译 HTTP ' + resp.status); // 非 2xx
    const data = await resp.json(); // 解析 JSON
    const out = data && data.responseData && data.responseData.translatedText; // 取译文
    if (!out) throw new Error('免费翻译返回为空：' + JSON.stringify(data).slice(0, 150)); // 空结果
    if (/MYMEMORY WARNING|INVALID LANGUAGE PAIR|QUERY LENGTH LIMIT/i.test(out)) throw new Error('免费翻译受限：' + out.slice(0, 150)); // 额度用尽等提示
    results.push(out); // 收集
  }
  return results.join('\n').trim(); // 拼接返回
}

// 统一翻译入口：按设置选择通道（api=OpenAI 兼容接口，free=免费免密钥通道）
async function translate(settings, text) {
  const raw = (settings && settings.api && settings.api.translator) || 'api'; // 默认走 API 通道
  const mode = raw === 'edge' ? 'free' : raw; // 兼容旧版存的 edge 值（微软端点已下线）
  if (mode === 'free') return translateFree(text); // 免费通道
  return translateApi(settings, text); // 自备 Key 通道
}

// 解析 AI 分类返回：容忍代码块包裹/前后多余文字，只认内置类别（纯函数，便于单测）
function parseAiClassify(text, count) {
  const raw = String(text || ''); // 统一字符串
  const m = raw.match(/\[[\s\S]*\]/); // 抓取 JSON 数组片段
  if (!m) return null; // 没有数组结构视为失败
  let arr; // 解析结果
  try { arr = JSON.parse(m[0]); } catch (e) { return null; } // 非法 JSON 视为失败
  if (!Array.isArray(arr)) return null; // 必须是数组
  const out = new Array(count).fill(null); // 按序号落位
  for (const it of arr) { // 逐项
    const i = Number(it && it.i) - 1; // 序号转 0 基
    const c = it && it.c; // 类别
    if (i >= 0 && i < count && classifyRef.isValidCategory(c)) out[i] = c; // 只接受合法类别
  }
  return out.some((x) => x) ? out : null; // 全空视为失败
}

// AI 语义分类：按内容主题把文档归到内置类别（每批 15 个，控制单次 token 与输出长度）
async function classifyWithAi(settings, docs) {
  const cfg = requireApi(settings); // 校验并取 API 配置
  const out = new Array(docs.length).fill(null); // 结果数组
  const BATCH = 15; // 每批数量
  for (let start = 0; start < docs.length; start += BATCH) { // 分批串行
    const chunk = docs.slice(start, start + BATCH); // 当前批
    const list = chunk.map((d, i) => (i + 1) + '. 文件名：' + d.name + '\n   内容摘要：' + (d.excerpt || '（无正文）')).join('\n'); // 组装文档清单
    const system = '你是严格的内容分类器。把每个文档归入一个类别，只能从这些类别中选：' + classifyRef.CATEGORIES.join('、') + '。都明显不合适才选「其他」。'
      + '只输出 JSON 数组，形如 [{"i":1,"c":"编程代码"}]，不要解释、不要代码块标记。'; // 约束输出格式
    let resp; // 响应
    try { // 网络异常单独提示
      resp = await fetch(cfg.base + '/chat/completions', { // 对话补全
        method: 'POST', // POST
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.key }, // JSON + 鉴权
        signal: AbortSignal.timeout(120000), // 2 分钟超时（批处理较慢）
        body: JSON.stringify({ model: cfg.model, temperature: 0, messages: [{ role: 'system', content: system }, { role: 'user', content: list }] }) // 请求体
      });
    } catch (e) { // 网络失败
      throw new Error('AI 分类请求失败：' + e.message); // 抛出由调用方回退
    }
    if (!resp.ok) { // 非 2xx
      const b = await resp.text().catch(() => ''); // 错误体
      throw new Error('AI 分类 HTTP ' + resp.status + '：' + b.slice(0, 150)); // 抛出
    }
    const data = await resp.json(); // 解析
    const content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content; // 取模型输出
    const parsed = parseAiClassify(content, chunk.length); // 解析分类
    if (parsed) parsed.forEach((c, j) => { if (c) out[start + j] = c; }); // 落位
  }
  return out; // 返回（未识别的项为 null，调用方保留规则结果）
}

module.exports = { translate, translateApi, translateFree, detectTargetLang, splitText, transcribe, listModels, normalizeModels, classifyWithAi, parseAiClassify }; // 导出 AI 接口
