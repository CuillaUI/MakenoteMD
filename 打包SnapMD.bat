@echo off
rem MakenoteMD 双击打包脚本：编译最新源码并生成 dist\MakenoteMD.exe（扁平目录）
rem 需已安装 Node.js 与运行 npm install 安装依赖
cd /d "%~dp0"
echo 正在打包 MakenoteMD...
node scripts/pack.js
if %errorlevel% neq 0 (
    echo 打包失败，见上方错误信息。
    pause
    exit /b %errorlevel%
)
echo.
echo 打包完成，exe 已生成：%~dp0dist\MakenoteMD.exe
pause
