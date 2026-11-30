# send-hotkey.ps1 —— 用 SendInput 在系统层面按下组合键（全局快捷键与焦点无关）
param([string]$Keys = "^+a") # 入参：SendKeys 格式（^=Ctrl +=Shift %=Alt）
Add-Type -AssemblyName System.Windows.Forms # 引入 WinForms 的 SendKeys
Start-Sleep -Milliseconds 200 # 等目标就绪
[System.Windows.Forms.SendKeys]::SendWait($Keys) # 发送组合键
Write-Output "sent: $Keys" # 输出结果