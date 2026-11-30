// classify.js —— 内容分类引擎：按【内容主题】归类（提示词/编程/股票/娱乐/学习…），辅以形态识别
// 设计原则：规则分类为确定性兜底（离线可跑、可单测）；AI 分类在 ai.js 中按同一套类别做语义判断

// 内置主题类别（用户可在此增减关键词；AI 分类也只会从这些类别中选）
const CATEGORIES = ['提示词', '编程代码', '股票理财', '娱乐新闻', '学习考试', '工作办公', '生活日常', '阅读剪藏', '其他'];

// 各主题特征词表：命中越多得分越高，文件名命中权重高于正文
const TOPIC_WORDS = {
  提示词: ['提示词', 'prompt', '咒语', 'negative', '画图', '生图', '文生图', '图生图', '文生视频', '图生视频', '运镜', '分镜', '镜头',
    '景别', '采样', 'seed', 'lora', 'comfyui', 'midjourney', 'stable diffusion', '即梦', '可灵', 'seedance', 'sora', '参考图', '重绘', '出图', '出片'],
  编程代码: ['代码', '函数', '接口', '报错', 'bug', '调试', '部署', '数据库', 'api', '配置', '脚本', 'git', '编译', '依赖', '框架',
    '服务器', '日志', '运维', 'python', 'javascript', 'typescript', 'react', 'vue', 'sql', 'docker', '前端', '后端', '正则', '算法'],
  股票理财: ['股票', '大盘', '涨停', '跌停', '仓位', 'k线', '均线', '财报', '市盈率', '基金', 'etf', '投资', '减仓', '加仓', '行情',
    'a股', '港股', '美股', '北向', '板块', '龙虎榜', '市值', '分红', '收益率', '止损', '止盈', '选股', '复盘', '成交量'],
  娱乐新闻: ['明星', '影视', '综艺', '八卦', '绯闻', '剧集', '票房', '偶像', '演唱会', '官宣', '热搜', '出道', '走红', '恋情',
    '结婚', '离婚', '塌房', '粉丝', '路演', '预告片', '主演', '导演', '片段'],
  学习考试: ['考试', '复习', '知识点', '真题', '课程', '教材', '笔记', '论文', '题库', '四六级', '考研', '证书', '单词', '章节',
    '作业', '讲义', '考点', '习题', '期末', '高考', '雅思', '托福', '测验'],
  工作办公: ['会议', '项目', '需求', '汇报', '排期', '周报', '月报', '任务', '对接', '方案', '评审', 'okr', 'kpi', '绩效',
    '客户', '合同', '流程', '纪要', '待办', '里程碑'],
  生活日常: ['菜谱', '购物', '旅行', '健康', '运动', '电影', '餐厅', '预算', '家庭', '装修', '美食', '健身', '旅游', '天气',
    '菜市场', '做饭', '体检', '睡眠', '育儿', '宠物'],
  阅读剪藏: ['剪藏', '来源', '阅读更多', '收藏', '摘录', '原文', '转载', '引述', '书籍', '书摘', '文章', '公众号']
};

// 从 md 正文判断包含哪些形态（图片/视频/语音/文字），用于展示标签，不再作为分组依据
function detectForms(md) {
  const s = String(md || ''); // 统一字符串
  const hasImage = /!\[[^\]]*\]\([^)]+\)/.test(s) || /<img[\s>]/i.test(s); // markdown 图片或 img 标签
  const hasVideo = /<video[\s>]/i.test(s) || /\.(webm|mp4|mov|avi|mkv)\b/i.test(s); // video 标签或视频扩展名
  const hasAudio = /<audio[\s>]/i.test(s) || /\.(mp3|wav|m4a|aac|flac)\b/i.test(s); // audio 标签或音频扩展名
  const rest = s.replace(/!\[[^\]]*\]\([^)]+\)/g, '').replace(/<(video|audio|img)[^>]*>[\s\S]*?<\/\1>/gi, '').replace(/<(video|audio|img)[^>]*>/gi, '').replace(/^\s*[#>*-]\s*$/gm, '').trim(); // 去掉标记后的正文
  const hasText = rest.length > 15; // 剩余正文超过 15 字符才算有文字
  return { hasImage, hasVideo, hasAudio, hasText }; // 返回各形态存在性
}

// 取内容主形态：优先级 视频 > 语音 > 图片 > 文字（仅用于展示标签）
function primaryForm(md) {
  const f = detectForms(md); // 形态探测
  if (f.hasVideo) return '视频'; // 视频最优先
  if (f.hasAudio) return '语音'; // 其次语音
  if (f.hasImage) return '图片'; // 再次图片
  return '文字'; // 兜底文字
}

// 按关键词给内容打主题分，返回得分最高的类别与命中词（无命中归“其他”）
function classifyTopic(text, name) {
  const body = String(text || '').toLowerCase(); // 正文统一小写
  const title = String(name || '').toLowerCase(); // 文件名统一小写
  const scores = {}; // 各类得分
  const hits = {}; // 各类命中词
  for (const topic of Object.keys(TOPIC_WORDS)) { // 遍历主题
    let score = 0; // 该主题得分
    const hitList = []; // 命中词
    for (const w of TOPIC_WORDS[topic]) { // 遍历关键词
      const low = w.toLowerCase(); // 协议小写
      const inTitle = title.includes(low); // 标题命中
      const bodyCount = body.split(low).length - 1; // 正文出现次数
      if (inTitle) { score += 4; hitList.push(w); } // 标题命中权重最高
      if (bodyCount > 0) { score += Math.min(bodyCount, 5); if (!inTitle) hitList.push(w); } // 正文按次数计（封顶 5）
    }
    scores[topic] = score; // 记录
    hits[topic] = hitList.slice(0, 4); // 最多留 4 个命中词
  }
  let best = '其他'; // 默认其他
  let bestScore = 0; // 最高分
  for (const topic of Object.keys(scores)) { // 找最高分
    if (scores[topic] > bestScore) { best = topic; bestScore = scores[topic]; } // 严格大于，平手取先出现者
  }
  if (bestScore < 3) return { topic: '其他', score: bestScore, hits: [] }; // 分数太低视为无法判断
  return { topic: best, score: bestScore, hits: hits[best] }; // 返回主题与命中词
}

// 提取用于 AI 判断的内容摘要：去掉图片与标记，取前 240 字（够判断主题，又省 token）
function makeExcerpt(md, limit) {
  const max = limit || 240; // 默认 240 字
  const plain = String(md || '')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ') // 去图片
    .replace(/<[^>]+>/g, ' ') // 去标签
    .replace(/[#>*`_~|-]{1,}/g, ' ') // 去 markdown 标记
    .replace(/\s+/g, ' ') // 合并空白
    .trim(); // 去首尾空白
  return plain.slice(0, max); // 截断
}

// 对单个 md 做完整分类：形态（标签）+ 主题（分组）+ 摘要（AI 判断/界面预览用）
function classifyDoc(content, name) {
  const md = String(content || ''); // 正文
  const form = primaryForm(md); // 主形态（标签）
  const { topic, score, hits } = classifyTopic(md, name); // 规则主题
  return { form, topic, score, hits, excerpt: makeExcerpt(md, 240) }; // 返回分类结果
}

// 校验 AI 返回的类别是否在合法类别内（供 ai.js 使用）
function isValidCategory(c) {
  return CATEGORIES.includes(String(c || '')); // 必须在内置类别中
}

module.exports = { CATEGORIES, TOPIC_WORDS, detectForms, primaryForm, classifyTopic, classifyDoc, makeExcerpt, isValidCategory }; // 导出分类引擎