# pick-folder.ps1 —— 在系统"选择文件夹"对话框里用地址栏输入路径并确认（自动化验证用）
param([string]$Path) # 入参：目标文件夹绝对路径
Add-Type -AssemblyName System.Windows.Forms # 引入 SendKeys
$old = $null # 备份原剪贴板文本
try { $old = Get-Clipboard -Raw -ErrorAction SilentlyContinue } catch { } # 尽力备份
Set-Clipboard -Value $Path # 把路径放进剪贴板
Start-Sleep -Milliseconds 400 # 等待对话框就绪
[System.Windows.Forms.SendKeys]::SendWait('^l') # Ctrl+L 聚焦地址栏
Start-Sleep -Milliseconds 500 # 等地址栏展开
[System.Windows.Forms.SendKeys]::SendWait('^v') # 粘贴路径
Start-Sleep -Milliseconds 400 # 等路径填入
[System.Windows.Forms.SendKeys]::SendWait('{ENTER}') # 回车跳转到该文件夹
Start-Sleep -Milliseconds 800 # 等目录加载
[System.Windows.Forms.SendKeys]::SendWait('{ENTER}') # 再回车确认选择
Start-Sleep -Milliseconds 500 # 等对话框关闭
if ($old) { Set-Clipboard -Value $old } # 还原剪贴板文本
Write-Output "picked: $Path" # 输出结果