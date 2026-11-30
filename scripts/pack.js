// pack.js —— exe 打包脚本：electron-packager 编程式调用，产出 dist/MakenoteMD-win32-x64/MakenoteMD.exe
const path = require('path'); // 路径模块
const packager = require('electron-packager'); // 打包器

process.env.ELECTRON_MIRROR = 'https://npmmirror.com/mirrors/electron/'; // Electron 二进制国内镜像（缓存未命中时下载用）
const projRoot = path.join(__dirname, '..'); // 项目根目录

packager({ // 执行打包
  dir: projRoot, // 源目录
  name: 'MakenoteMD', // 应用名（exe 文件名）
  platform: 'win32', // Windows 平台
  arch: 'x64', // 64 位
  out: path.join(projRoot, 'dist'), // 输出到 dist 目录
  overwrite: true, // 覆盖旧产物
  icon: path.join(projRoot, 'assets', 'logo.ico'), // exe 图标（品牌 LOGO）
  electronVersion: require('electron/package.json').version, // 锁定已安装的 Electron 版本（复用缓存）
  appVersion: require(path.join(projRoot, 'package.json')).version, // 应用版本号写入 exe 元数据
  appCopyright: 'Copyright © 2026 cuillaui', // 版权信息
  win32metadata: { FileDescription: 'MakenoteMD Markdown 笔记本', ProductName: 'MakenoteMD' }, // exe 文件属性
  ignore: [ // 排除开发文件，只打运行时必需内容
    /^\/dist/, // 排除打包输出目录自身
    /^\/notebook/, // 排除旧笔记本数据（数据在用户文档目录）
    /^\/\.ai-memory/, // 排除项目记忆
    /^\/scripts/, // 排除开发脚本
    /^\/启动/, // 排除源码启动 bat
    /^\/\.tmp/ // 排除临时文件
  ]
}).then((paths) => { // 打包成功
  console.log('打包完成：' + paths.join(', ')); // 输出产物路径
  console.log('exe 位置：' + path.join(paths[0], 'MakenoteMD.exe')); // 提示 exe 位置
}).catch((e) => { // 打包失败
  console.error('打包失败：' + e.message); // 输出错误
  process.exit(1); // 非零退出
});
