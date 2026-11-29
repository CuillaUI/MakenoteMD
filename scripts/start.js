// start.js —— 启动器：清除宿主可能注入的 ELECTRON_RUN_AS_NODE（否则 Electron 退化为纯 Node 无法启动 GUI），再拉起应用
delete process.env.ELECTRON_RUN_AS_NODE; // 删除该环境变量，确保 Electron 以完整 GUI 模式运行
const electronPath = require('electron'); // 纯 Node 下 require('electron') 返回二进制路径字符串
const { spawn } = require('child_process'); // 子进程模块
const path = require('path'); // 路径模块
const child = spawn(electronPath, [path.join(__dirname, '..')], { stdio: 'inherit', env: process.env }); // 启动 Electron 主进程，继承标准输入输出
child.on('exit', (code) => process.exit(code || 0)); // 应用退出时跟随退出码
