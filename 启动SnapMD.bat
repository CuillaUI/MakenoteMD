@echo off
rem MakenoteMD 启动脚本：双击即用（源码模式，需已安装 Node.js）
cd /d "%~dp0"
rem 切换到脚本所在的项目目录
call npm start
rem 启动 Electron 应用（窗口关闭后隐藏到托盘，托盘菜单退出）
pause
rem 应用退出后暂停，便于查看报错信息
