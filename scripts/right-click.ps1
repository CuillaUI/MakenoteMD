# right-click.ps1 —— 在指定屏幕坐标模拟一次真实右键点击（用于验证编辑器右键菜单）
param([int]$X = 800, [int]$Y = 300) # 入参：点击坐标
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class RightClickSim {
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); // 设置光标位置
    [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, int dwExtraInfo); // 鼠标事件
    public const uint RIGHTDOWN = 0x0008; // 右键按下
    public const uint RIGHTUP = 0x0010; // 右键抬起
}
"@
[RightClickSim]::SetCursorPos($X, $Y) # 移动光标到目标点
Start-Sleep -Milliseconds 200 # 等目标窗口响应
[RightClickSim]::mouse_event([RightClickSim]::RIGHTDOWN, 0, 0, 0, 0) # 按下右键
Start-Sleep -Milliseconds 80 # 短暂保持
[RightClickSim]::mouse_event([RightClickSim]::RIGHTUP, 0, 0, 0, 0) # 抬起右键
Write-Output "right click at ($X,$Y)" # 输出结果