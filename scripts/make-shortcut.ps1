# make-shortcut.ps1 —— 在用户桌面创建 MakenoteMD exe 快捷方式
$ws = New-Object -ComObject WScript.Shell # 创建 WScript Shell COM 对象
$desktop = [Environment]::GetFolderPath('Desktop') # 获取真实桌面路径（兼容 OneDrive 重定向）
$lnk = Join-Path $desktop 'MakenoteMD.lnk' # 快捷方式完整路径
$sc = $ws.CreateShortcut($lnk) # 创建快捷方式对象
$sc.TargetPath = 'D:\Programs\MakenoteMD\dist\MakenoteMD-win32-x64\MakenoteMD.exe' # 指向打包 exe
$sc.WorkingDirectory = 'D:\Programs\MakenoteMD\dist\MakenoteMD-win32-x64' # 工作目录设为 exe 所在目录
$sc.IconLocation = 'D:\Programs\MakenoteMD\assets\logo.ico' # 使用品牌 LOGO 图标
$sc.Description = 'MakenoteMD Markdown 笔记本' # 快捷方式说明
$sc.Save() # 保存快捷方式
Write-Output ('快捷方式已创建: ' + $lnk) # 输出结果
