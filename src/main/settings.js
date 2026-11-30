// settings.js —— 设置持久化模块：读写用户设置（快捷键、API、笔记本目录），存放在 userData 目录，不进笔记本、不进 git
const fs = require('fs'); // 引入文件系统模块，用于读写设置文件
const path = require('path'); // 引入路径模块，用于拼接设置文件路径
const { app } = require('electron'); // 引入 electron app 对象，用于获取 userData 目录

// 默认设置：快捷键可自定义，API 默认指向阿里百炼 DashScope 兼容模式（用户可在设置页修改）
const DEFAULTS = {
  shortcuts: { // 全局快捷键配置节
    shot: 'Ctrl+Shift+A', // 截图快捷键，默认 Ctrl+Shift+A
    record: 'Ctrl+Shift+R', // 区域录屏快捷键，默认 Ctrl+Shift+R（录制中再按一次停止）
    clip: 'Ctrl+Shift+C', // 网页剪藏快捷键，默认 Ctrl+Shift+C（读取剪贴板转 Markdown）
    show: 'Ctrl+Shift+M' // 显示/隐藏主窗口快捷键，默认 Ctrl+Shift+M
  },
  notebookDir: '', // 笔记本根目录，空字符串表示使用默认值（文档\MakenoteMD，见 resolveNotebookDir）
  api: { // OpenAI 兼容 API 配置节（翻译与语音转写共用）
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', // API 基础地址，默认百炼兼容模式
    apiKey: '', // API 密钥，只存本机 userData，绝不写入笔记本或日志
    model: 'qwen-plus', // 翻译使用的对话模型
    asrModel: 'qwen-audio-3.0-asr-flash', // 语音转写模型：百炼走原生多模态接口，该空间若无此模型可在设置页改为 qwen3-asr-flash
    translator: 'api' // 翻译通道：api=OpenAI 兼容接口（需密钥，质量更好），free=免费免密钥通道（MyMemory，有每日额度）
  },
  apiProfiles: [], // 已保存的 AI 服务配置档案：每项 {id, name, baseUrl, apiKey, model, asrModel}
  classifyOnCapture: true, // 捕获内容自动归类：没有打开文件时，按形态落到 分类/图片|视频|语音|文字/<年-月>.md
  recentFolders: [] // 最近打开过的外部文件夹绝对路径（最新在前，供侧栏快捷再次打开）
};

// 计算设置文件路径：userData/settings.json（跟随系统用户目录，卸载重装不丢）
function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json'); // 拼接 userData 下的设置文件名
}

// 读取设置：文件不存在或损坏时回退默认值，保证应用永远能启动
function load() {
  try { // 尝试读取并解析设置文件
    const raw = fs.readFileSync(settingsPath(), 'utf-8'); // 读取设置文件全文
    const saved = JSON.parse(raw); // 解析 JSON 为对象
    // 深合并：默认值兜底，已保存的字段覆盖默认值（防止旧版本设置缺字段）
    return {
      shortcuts: { ...DEFAULTS.shortcuts, ...(saved.shortcuts || {}) }, // 合并快捷键节
      notebookDir: saved.notebookDir || DEFAULTS.notebookDir, // 合并笔记本目录
      api: { ...DEFAULTS.api, ...(saved.api || {}) }, // 合并 API 节
      apiProfiles: Array.isArray(saved.apiProfiles) ? saved.apiProfiles : [], // 已保存的 AI 服务配置档案（旧版本无此字段则空数组）
      classifyOnCapture: saved.classifyOnCapture !== false, // 捕获自动归类开关（缺省 true，旧设置保持开启）
      recentFolders: Array.isArray(saved.recentFolders) ? saved.recentFolders.filter((p) => typeof p === 'string' && p) : [] // 最近打开的外部文件夹列表（旧版本无此字段则空数组）
    };
  } catch (e) { // 文件不存在或 JSON 损坏
    return JSON.parse(JSON.stringify(DEFAULTS)); // 返回默认值的深拷贝，避免调用方污染常量
  }
}

// 保存设置：整体写入 JSON 文件（调用方负责传入完整设置对象）
function save(settings) {
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true }); // 确保 userData 目录存在
  fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2), 'utf-8'); // 美化写入设置文件
  return settings; // 回传保存后的设置，方便调用方直接使用
}

// 计算生效的笔记本根目录：用户设置为空时回退到"文档/MakenoteMD"（开发与打包后一致，数据与程序分离）
function resolveNotebookDir(settings) {
  if (settings.notebookDir && settings.notebookDir.trim()) return settings.notebookDir.trim(); // 用户自定义目录优先
  return path.join(app.getPath('documents'), 'MakenoteMD'); // 默认：用户文档目录下的 MakenoteMD（资源管理器可见，重装不丢）
}

module.exports = { load, save, resolveNotebookDir, DEFAULTS }; // 导出设置模块接口
