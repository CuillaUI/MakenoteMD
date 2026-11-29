// check.js —— 核心逻辑自检：mock electron 后单测 store/clip/settings/路径工具，并实测 Windows OCR
const fs = require('fs'); // 文件系统：临时目录与测试图片
const path = require('path'); // 路径拼接
const os = require('os'); // 临时目录
const Module = require('module'); // 模块系统：拦截 electron 依赖
const { spawnSync } = require('child_process'); // 子进程：PowerShell 生成测试图

const projRoot = path.join(__dirname, '..'); // 项目根目录
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'makenote-check-')); // 独立临时测试目录
let passed = 0; // 通过计数
let failed = 0; // 失败计数

// 断言工具：条件为真则通过，否则打印失败
function assert(cond, name) {
  if (cond) { passed++; console.log('  ✓ ' + name); } // 通过
  else { failed++; console.error('  ✗ ' + name); } // 失败
}

// ---- mock electron：让主进程模块能在纯 Node 下运行 ----
const fakeElectron = { // 伪造 electron 导出
  app: { getPath: () => tmp, getAppPath: () => projRoot, getVersion: () => '0.01' }, // app 路径指向临时目录
  shell: { trashItem: async (p) => { fs.rmSync(p, { recursive: true, force: true }); } }, // 删除=直接删（测试环境无回收站）
  BrowserWindow: class { }, // 窗口类占位（capture 模块顶层解构需要）
  desktopCapturer: { getSources: async () => [] }, // 抓屏占位
  screen: { getPrimaryDisplay: () => ({ id: 1, size: { width: 1920, height: 1080 }, scaleFactor: 1, workArea: { x: 0, y: 0, width: 1920, height: 1032 } }) }, // 屏幕占位（workArea 排除 48px 任务栏）
  nativeImage: { createFromDataURL: () => ({ crop: (r) => ({ toPNG: () => Buffer.from('png:' + JSON.stringify(r)) }) }) }, // 图像 mock：crop 参数写入假 PNG 便于断言
  ipcMain: { once: () => { }, on: () => { }, handle: () => { }, removeAllListeners: () => { } }, // IPC 占位
  clipboard: { // 剪贴板 mock（clip 测试用）
    readHTML: () => '<h1>测试标题</h1><p>正文<strong>加粗</strong>与<em>斜体</em></p><table><thead><tr><th>列A</th><th>列B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>', // 富文本 HTML
    readText: () => '测试标题 正文', // 纯文本
    readBookmark: () => ({ title: '示例页', url: 'https://example.com' }), // 书签
    writeImage: () => { } // 写图片到剪贴板（截图流程调用，测试中空实现）
  }
};
const origResolve = Module._resolveFilename; // 保存原解析函数
Module._resolveFilename = function (request, ...args) { // 拦截模块解析
  if (request === 'electron') return 'electron-mock'; // electron 指向 mock
  return origResolve.call(this, request, ...args); // 其他正常
};
require.cache['electron-mock'] = { id: 'electron-mock', filename: 'electron-mock', loaded: true, exports: fakeElectron }; // 注入 mock 缓存

// ---- 1. store 文件管理测试 ----
console.log('[1] store 文件管理'); // 分组标题
const store = require('../src/main/store'); // 加载被测模块
store.init(path.join(tmp, 'notebook')); // 初始化测试笔记本
const f1 = store.createFile('', '笔记一'); // 根目录新建
assert(f1 === '笔记一.md', '新建 md 文件返回相对路径'); // 断言路径
const f2 = store.createFile('', '笔记一'); // 重名新建
assert(f2 === '笔记一-1.md', '重名自动加序号'); // 断言去重
store.writeFile(f1, '# 你好\n\n内容'); // 写入内容
assert(store.readFile(f1) === '# 你好\n\n内容', '读写内容一致'); // 断言读写
const d1 = store.createFolder('', '分类A'); // 新建文件夹
const d2 = store.createFolder(d1, '子分类'); // 嵌套文件夹
assert(d2 === '分类A/子分类', '多级文件夹创建'); // 断言嵌套
const moved = store.move(f1, d2); // 拖动文件到深层目录
assert(moved === '分类A/子分类/笔记一.md', '文件移动到多级目录'); // 断言移动结果
assert(store.readFile(moved) === '# 你好\n\n内容', '移动后内容不变'); // 断言内容
const renamed = store.rename(moved, '改名后'); // 重命名
assert(renamed === '分类A/子分类/改名后.md', '重命名保留目录与扩展名'); // 断言
let threw = false; // 越界标记
try { store.move(d1, d2); } catch (e) { threw = true; } // 把父目录移入子目录应拒绝
assert(threw, '禁止把文件夹移入自身后代'); // 断言
threw = false; // 复位
try { store.abs('../../etc/passwd'); } catch (e) { threw = true; } // 路径穿越应拒绝
assert(threw, '路径越界校验生效'); // 断言
const tree = store.listTree(); // 扫描树
assert(tree.some((n) => n.name === '分类A' && n.type === 'dir'), '目录树包含文件夹'); // 断言
assert(!tree.some((n) => n.name === 'assets'), 'assets 附件目录不进树'); // 断言隐藏
store.trash(renamed); // 删除文件
assert(!fs.existsSync(store.abs(renamed)), '删除后文件不存在'); // 断言

// ---- 2. clip 网页剪藏测试 ----
console.log('[2] clip 网页剪藏'); // 分组标题
const clip = require('../src/main/clip'); // 加载模块
const r = clip.clipNow(); // 执行剪藏
assert(r.ok && r.kind === 'html', 'HTML 剪藏成功'); // 断言
assert(r.md.includes('# 测试标题'), 'h1 转 ATX 标题'); // 断言标题
assert(r.md.includes('**加粗**'), 'strong 转粗体'); // 断言粗体
assert(r.md.includes('| 列A | 列B |'), '表格转 GFM 表格'); // 断言表格
assert(r.md.includes('https://example.com'), '附带来源链接'); // 断言来源

// ---- 3. settings 设置测试 ----
console.log('[3] settings 设置'); // 分组标题
const settings = require('../src/main/settings'); // 加载模块
const s0 = settings.load(); // 无文件时读默认
assert(s0.shortcuts.shot === 'Ctrl+Shift+A', '默认快捷键正确'); // 断言默认
s0.shortcuts.shot = 'Alt+S'; // 修改
settings.save(s0); // 保存
assert(settings.load().shortcuts.shot === 'Alt+S', '设置保存后读回一致'); // 断言往返
assert(settings.resolveNotebookDir({ notebookDir: '' }).includes('MakenoteMD'), '空目录回退默认 文档/MakenoteMD'); // 断言回退
assert(Array.isArray(settings.load().apiProfiles), '旧设置文件缺少 apiProfiles 时回退为空数组'); // 断言向后兼容
const profSettings = { ...settings.load(), apiProfiles: [{ id: 'p1', name: '测试配置', baseUrl: 'http://x/v1', apiKey: 'k', model: 'm', asrModel: 'a' }] }; // 构造带档案的设置
settings.save(profSettings); // 保存
assert(settings.load().apiProfiles.length === 1 && settings.load().apiProfiles[0].name === '测试配置', 'AI 配置档案保存后读回一致'); // 断言档案往返

// ---- 4. 渲染层路径工具测试（从 app.js 提取函数源码执行）----
console.log('[4] 路径工具'); // 分组标题
const appSrc = fs.readFileSync(path.join(projRoot, 'src', 'renderer', 'app.js'), 'utf-8'); // 读 app.js 源码
const fnSrc = appSrc.match(/function resolveRel[\s\S]*?\n}/)[0] + '\n' + appSrc.match(/function relFromRoot[\s\S]*?\n}/)[0]; // 提取两个函数
eval(fnSrc); // 注入当前作用域
assert(resolveRel('分类A/子分类', '../../assets/x.png') === 'assets/x.png', 'resolveRel 处理 ../ 回退'); // 断言
assert(resolveRel('', 'assets/x.png') === 'assets/x.png', 'resolveRel 根目录直连'); // 断言
assert(resolveRel('a', 'https://x.com/y.png') === null, 'resolveRel 拒绝远程路径'); // 断言
assert(relFromRoot('assets/x.png', '分类A/子分类') === '../../assets/x.png', 'relFromRoot 深层相对路径'); // 断言
assert(relFromRoot('assets/x.png', '') === 'assets/x.png', 'relFromRoot 根目录相对路径'); // 断言

// ---- 5. 截图裁剪逻辑测试（DPI 换算 + 附件保存）----
console.log('[5] 截图裁剪'); // 分组标题
const capture = require('../src/main/capture'); // 加载截图模块
const sess = { fullDataURL: 'data:image/png;base64,TEST', scaleFactor: 1.5 }; // 模拟抓屏会话（1.5 倍 DPI）
const shot = capture.saveShot({ x: 10, y: 20, width: 100, height: 50 }, sess); // CSS 像素选区裁剪
assert(shot.relPath.startsWith('assets/截图-') && shot.relPath.endsWith('.png'), '截图附件路径规范'); // 断言路径
const shotBytes = fs.readFileSync(shot.absPath, 'utf-8'); // 读假 PNG 内容（含 crop 参数）
assert(shotBytes.includes('"x":15') && shotBytes.includes('"y":30'), '裁剪坐标按 DPI 换算（10→15, 20→30）'); // 断言坐标
assert(shotBytes.includes('"width":150') && shotBytes.includes('"height":75'), '裁剪尺寸按 DPI 换算（100→150, 50→75）'); // 断言尺寸

// ---- 6. 悬浮条贴边逻辑测试（从 main.js 提取纯函数执行）----
console.log('[6] 悬浮条贴边'); // 分组标题
const mainSrc = fs.readFileSync(path.join(projRoot, 'src', 'main', 'main.js'), 'utf-8'); // 读主进程源码
const fbSrc = mainSrc.match(/const FB = \{[^\n]*\}/)[0] + '\n' + // 提取尺寸常量
  mainSrc.match(/function fbBounds[\s\S]*?\n}/)[0] + '\n' + // 提取坐标计算函数
  mainSrc.match(/function fbClampAlong[\s\S]*?\n}/)[0] + '\n' + // 提取夹紧函数
  mainSrc.match(/function fbNearestEdge[\s\S]*?\n}/)[0]; // 提取最近边函数
const screen = fakeElectron.screen; // 为提取函数提供 screen 全局
eval(fbSrc); // 注入当前作用域
assert(fbBounds('bottom', 100, false).y === 1028, '底边隐藏态只露 4px 细条（任务栏上方）'); // 断言底边隐藏
assert(fbBounds('bottom', 100, true).y === 986, '底边展开态完整显示于任务栏上方'); // 断言底边展开
assert(fbBounds('top', 100, false).y === 4 - 46, '顶边隐藏态只露底部细条'); // 断言顶边
assert(fbBounds('left', 100, false).x === 4 - 300, '左边隐藏态只露右侧细条'); // 断言左边
assert(fbBounds('right', 100, false).x === 1920 - 4, '右边隐藏态只露左侧细条'); // 断言右边
assert(fbNearestEdge(960, 1000) === 'bottom', '近底边吸附底边'); // 断言吸附
assert(fbNearestEdge(100, 500) === 'left', '近左边吸附左边'); // 断言吸附
assert(fbNearestEdge(1900, 500) === 'right', '近右边吸附右边'); // 断言吸附
assert(fbNearestEdge(960, 10) === 'top', '近顶边吸附顶边'); // 断言吸附
assert(fbClampAlong('bottom', -50) === 0, '沿边位置下限夹紧'); // 断言夹紧
assert(fbClampAlong('bottom', 5000) === 1620, '沿边位置上限夹紧'); // 断言夹紧

// ---- 7. 模型列表规范化（AI 设置页下拉框）----
console.log('[7] 模型列表规范化'); // 分组标题
const aiMod = require('../src/main/ai'); // 加载 AI 模块
const nm = aiMod.normalizeModels; // 取纯函数
assert(JSON.stringify(nm({ data: [{ id: 'qwen-plus' }, { id: 'qwen-max' }] })) === '["qwen-max","qwen-plus"]', 'OpenAI 格式解析并排序'); // 断言标准格式
assert(JSON.stringify(nm({ models: [{ name: 'b-model' }, { name: 'a-model' }] })) === '["a-model","b-model"]', '兼容 models[]/name 字段'); // 断言兼容格式
assert(JSON.stringify(nm({ data: ['z-model'] })) === '["z-model"]', '兼容字符串数组'); // 断言字符串数组
assert(JSON.stringify(nm({ data: [{ id: 'dup' }, { id: 'dup' }, { id: '' }] })) === '["dup"]', '去重并过滤空值'); // 断言去重
assert(nm({}).length === 0, '空响应返回空数组不抛错'); // 断言空响应
assert(aiMod.detectTargetLang('这是中文内容') === 'en', '中文文本译成英文'); // 断言方向判断
assert(aiMod.detectTargetLang('This is English') === 'zh-Hans', '英文文本译成中文'); // 断言方向判断
assert(aiMod.detectTargetLang('这是一段较长的中文内容 mixed') === 'en', '汉字占优的混合文本译英文'); // 断言混合文本（汉字 9 > 字母 5）
assert(aiMod.detectTargetLang('English dominates 中文') === 'zh-Hans', '字母占优的混合文本译中文'); // 断言混合文本（字母 16 > 汉字 2）
assert(aiMod.detectTargetLang('12345') === 'zh-Hans', '纯数字默认译中文'); // 断言边界
// 分段函数：短片不分段、超长按句切、空行保留
assert(JSON.stringify(aiMod.splitText('短句')) === '["短句"]', '短片不分段'); // 断言短片
const longLine = ('这是一个很长的句子。'.repeat(60)); // 构造超长文本
assert(aiMod.splitText(longLine).every((s) => s.length <= 450), '超长文本按句切分且每段不超限'); // 断言分段上限
assert(aiMod.splitText('第一行\n\n第三行').length === 3, '空行保留段落结构'); // 断言空行

// ---- 8. Windows OCR 实测（PowerShell System.Drawing 生成含中英文的测试图）----
console.log('[8] Windows OCR 实测'); // 分组标题
const testImg = path.join(tmp, 'ocr-test.png'); // 测试图路径
const psGen = // 生成图片的 PowerShell 脚本（28pt 雅黑，接近屏幕实际渲染清晰度）
  'Add-Type -AssemblyName System.Drawing; ' +
  '$bmp = New-Object System.Drawing.Bitmap(560, 120); ' +
  '$g = [System.Drawing.Graphics]::FromImage($bmp); ' +
  '$g.Clear([System.Drawing.Color]::White); ' +
  '$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAlias; ' +
  '$font = New-Object System.Drawing.Font("Microsoft YaHei", 28); ' +
  '$g.DrawString("你好世界 OCR 测试 123", $font, [System.Drawing.Brushes]::Black, 12, 35); ' +
  '$bmp.Save("' + testImg.replace(/\\/g, '\\\\') + '", [System.Drawing.Imaging.ImageFormat]::Png); ' +
  '$g.Dispose(); $bmp.Dispose()';
const gen = spawnSync('powershell.exe', ['-NoProfile', '-Command', psGen], { windowsHide: true }); // 执行生成
assert(gen.status === 0 && fs.existsSync(testImg), '测试图片生成成功'); // 断言生成
const ocr = require('../src/main/ocr'); // 加载 OCR 模块（不依赖 electron）
ocr.ocrImage(testImg).then((res) => { // 异步 OCR
  assert(res.ok, 'OCR 调用成功' + (res.ok ? '' : '：' + res.error)); // 断言调用
  if (res.ok) { // 成功才检查文本
    assert(res.text.includes('你好世界'), 'OCR 识别中文且汉字间空格已清理'); // 断言中文+清理
    assert(res.text.includes('OCR'), 'OCR 识别大写英文'); // 断言英文
    assert(res.text.includes('123'), 'OCR 识别数字'); // 断言数字
  }
  // ---- 汇总 ----
  console.log('\n结果：' + passed + ' 通过，' + failed + ' 失败'); // 汇总输出
  fs.rmSync(tmp, { recursive: true, force: true }); // 清理临时目录
  process.exit(failed ? 1 : 0); // 有失败则非零退出
});
