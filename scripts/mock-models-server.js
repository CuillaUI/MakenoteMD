// mock-models-server.js —— 本地模拟 OpenAI 兼容 /models 接口，用于验证设置页模型下拉框（无需真实 API Key）
const http = require('http'); // 内置 http 模块，零依赖

const MODELS = ['qwen-plus', 'qwen-max', 'qwen-turbo', 'deepseek-chat', 'gpt-4o-mini']; // 模拟可用模型列表（基础项）
for (let i = 1; i <= 35; i++) MODELS.push('qwen-test-model-' + String(i).padStart(2, '0')); // 追加 35 个模型，用于验证下拉面板滚动
const PORT = 18777; // 固定端口，便于验证

const server = http.createServer((req, res) => { // 创建服务
  if (req.url === '/v1/models' && req.method === 'GET') { // 标准 OpenAI 模型列表路径
    const auth = req.headers.authorization || ''; // 读取鉴权头
    if (!auth.startsWith('Bearer ') || auth.length < 12) { // 校验是否有 Bearer 令牌（模拟真实服务鉴权）
      res.writeHead(401, { 'Content-Type': 'application/json' }); // 未鉴权
      res.end(JSON.stringify({ error: { message: 'invalid api key' } })); // 错误体
      return; // 结束
    }
    res.writeHead(200, { 'Content-Type': 'application/json' }); // 成功
    res.end(JSON.stringify({ object: 'list', data: MODELS.map((id) => ({ id, object: 'model' })) })); // OpenAI 格式模型列表
    return; // 结束
  }
  res.writeHead(404, { 'Content-Type': 'application/json' }); // 其他路径 404
  res.end(JSON.stringify({ error: 'not found' })); // 错误体
});
server.listen(PORT, '127.0.0.1', () => console.log('模拟模型服务已启动 http://127.0.0.1:' + PORT + '/v1')); // 启动监听