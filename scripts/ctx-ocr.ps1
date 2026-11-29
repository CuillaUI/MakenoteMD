# ctx-ocr.ps1 —— 连贯完成「右键图片 → 点击提取文字菜单项」，避免中间延迟导致菜单消失
param([int]$ImgX = 800, [int]$ImgY = 300, [int]$MenuX = 880, [int]$MenuY = 326) # 入参：图片坐标与菜单项坐标
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class MouseDo {
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); // 设置光标
    [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, int e); // 鼠标事件
    public const uint LD = 0x0002, LU = 0x0004, RD = 0x0008, RU = 0x0010; // 左键按下/抬起、右键按下/抬起
}
"@
[MouseDo]::SetCursorPos($ImgX, $ImgY) # 移到图片位置
Start-Sleep -Milliseconds 250 # 等窗口响应
[MouseDo]::mouse_event([MouseDo]::RD, 0, 0, 0, 0) # 右键按下（弹出菜单）
Start-Sleep -Milliseconds 60 # 短暂保持
[MouseDo]::mouse_event([MouseDo]::RU, 0, 0, 0, 0) # 右键抬起
Start-Sleep -Milliseconds 400 # 等菜单渲染完成
[MouseDo]::SetCursorPos($MenuX, $MenuY) # 移到「提取文字（OCR）」菜单项
Start-Sleep -Milliseconds 150 # 等菜单项高亮
[MouseDo]::mouse_event([MouseDo]::LD, 0, 0, 0, 0) # 左键按下（触发菜单项）
Start-Sleep -Milliseconds 60 # 短暂保持
[MouseDo]::mouse_event([MouseDo]::LU, 0, 0, 0, 0) # 左键抬起
Write-Output 'ctx-menu click done' # 输出结果