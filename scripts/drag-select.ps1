# drag-select.ps1 —— 用系统级 SendInput 模拟真实鼠标拖拽，用于自动化验证区域选择覆盖层
param([int]$X1 = 400, [int]$Y1 = 300, [int]$X2 = 900, [int]$Y2 = 650) # 入参：起止坐标
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class MouseSim {
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); // 设置光标位置
    [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, int dwExtraInfo); // 鼠标事件
    public const uint LEFTDOWN = 0x0002; // 左键按下
    public const uint LEFTUP = 0x0004; // 左键抬起
}
"@
[MouseSim]::SetCursorPos($X1, $Y1) # 移动到起点
Start-Sleep -Milliseconds 150 # 等覆盖层响应 mouseover
[MouseSim]::mouse_event([MouseSim]::LEFTDOWN, 0, 0, 0, 0) # 按下左键开始拖选
Start-Sleep -Milliseconds 120 # 短暂保持
for ($i = 1; $i -le 12; $i++) { # 分 12 步插值移动（确保 mousemove 事件连续触发）
    $x = [int]($X1 + ($X2 - $X1) * $i / 12) # 当前 x
    $y = [int]($Y1 + ($Y2 - $Y1) * $i / 12) # 当前 y
    [MouseSim]::SetCursorPos($x, $y) # 移动光标
    Start-Sleep -Milliseconds 25 # 步间延时
}
Start-Sleep -Milliseconds 120 # 停稳
[MouseSim]::mouse_event([MouseSim]::LEFTUP, 0, 0, 0, 0) # 松开左键完成选择
Write-Output "drag done: ($X1,$Y1) -> ($X2,$Y2)" # 输出结果