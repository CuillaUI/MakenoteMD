// clip.js —— 网页剪藏模块：读取系统剪贴板（HTML/书签/纯文本），转成 Markdown 片段
const { clipboard } = require('electron'); // electron 剪贴板 API：可读取浏览器复制的富文本 HTML
const TurndownService = require('turndown'); // HTML→Markdown 转换库
const { gfm } = require('turndown-plugin-gfm'); // GFM 插件：支持表格与删除线转换

// 构造 turndown 转换器：ATX 标题、围栏代码块、- 列表符，贴近常见 md 风格
function makeConverter() {
  const td = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' }); // 初始化转换器
  td.use(gfm); // 启用表格/删除线支持
  td.remove(['script', 'style', 'noscript', 'iframe']); // 移除脚本样式等无意义标签，避免脏内容进笔记
  return td; // 返回配置好的转换器
}

// 读取剪贴板并生成 Markdown 片段；返回 {ok, md, kind}，无内容时 ok=false
function clipNow() {
  const html = clipboard.readHTML(); // 读取富文本 HTML（浏览器复制网页时存在）
  const bookmark = clipboard.readBookmark(); // 读取书签（复制地址栏链接时存在）
  const text = clipboard.readText(); // 读取纯文本兜底
  const td = makeConverter(); // 创建转换器
  const now = new Date().toLocaleString('zh-CN', { hour12: false }); // 剪藏时间戳（中文格式）
  if (html && html.trim()) { // 优先处理富文本
    let body = html; // 待转换 HTML
    // 浏览器复制的 HTML 常带 <!--StartFragment--> 注释包裹，去掉注释保留正文
    body = body.replace(/<!--StartFragment-->|<!--EndFragment-->/gi, ''); // 清理片段注释
    const md = td.turndown(body).trim(); // 转换为 Markdown
    if (!md) return { ok: false, error: '剪贴板 HTML 转换后为空' }; // 转换空兜底
    // ponytail: 远程图片保留原 URL 不下载；升级路径=剪藏时把图片下载到 assets 并改写链接
    const head = bookmark && bookmark.url ? '> 来源：[' + (bookmark.title || bookmark.url) + '](' + bookmark.url + ') · ' + now + '\n\n' : '> 剪藏于 ' + now + '\n\n'; // 有来源链接则附来源
    return { ok: true, kind: 'html', md: head + md + '\n' }; // 返回带头部的 Markdown
  }
  if (bookmark && bookmark.url) { // 其次是书签链接
    return { ok: true, kind: 'bookmark', md: '- [' + (bookmark.title || bookmark.url) + '](' + bookmark.url + ')（' + now + '）\n' }; // 链接列表项
  }
  if (text && text.trim()) { // 最后纯文本
    return { ok: true, kind: 'text', md: text.trim() + '\n' }; // 原样插入
  }
  return { ok: false, error: '剪贴板为空：请先在浏览器中复制网页内容或链接' }; // 无内容提示
}

module.exports = { clipNow }; // 导出剪藏接口
