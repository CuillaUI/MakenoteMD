# ocr.ps1 —— Windows 原生 OCR 脚本：调用 WinRT Windows.Media.Ocr 识别图片文字（离线免费，中英文取决于系统语言包）
param([string]$ImagePath) # 入参：待识别图片的绝对路径
$ErrorActionPreference = 'Stop' # 遇到错误立即停止，避免输出半截结果
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8 # 控制台输出强制 UTF-8，防止中文乱码

Add-Type -AssemblyName System.Runtime.WindowsRuntime # 加载 WinRT 互操作程序集（异步方法转 Task 需要）

# 反射找到 AsTask 泛型方法：把 WinRT IAsyncOperation 转成 .NET Task 以便同步等待
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0] # 取第一个匹配的方法定义

# 等待 WinRT 异步操作完成并返回结果（PowerShell 调用 WinRT 异步的标准写法）
Function Await($WinRtTask, $ResultType) {
    $asTask = $asTaskGeneric.MakeGenericMethod($ResultType) # 构造指定结果类型的泛型方法
    $netTask = $asTask.Invoke($null, @($WinRtTask)) # 调用 AsTask 把 WinRT 操作转成 .NET Task
    $netTask.Wait(-1) | Out-Null # 无限等待任务完成（OCR 单图通常毫秒级）
    $netTask.Result # 返回任务结果
}

# 声明需要用到的 WinRT 类型（ContentType=WindowsRuntime 是 PS 加载 WinRT 的固定写法）
[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime] | Out-Null # 文件访问
[Windows.Storage.Streams.IRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime] | Out-Null # 文件流
[Windows.Graphics.Imaging.BitmapDecoder,Windows.Foundation,ContentType=WindowsRuntime] | Out-Null # 图片解码
[Windows.Graphics.Imaging.BitmapTransform,Windows.Foundation,ContentType=WindowsRuntime] | Out-Null # 缩放变换
[Windows.Graphics.Imaging.SoftwareBitmap,Windows.Foundation,ContentType=WindowsRuntime] | Out-Null # 位图
[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime] | Out-Null # OCR 引擎
[Windows.Media.Ocr.OcrResult,Windows.Foundation,ContentType=WindowsRuntime] | Out-Null # OCR 结果
[Windows.Globalization.Language,Windows.Globalization,ContentType=WindowsRuntime] | Out-Null # 语言对象

try { # 整体捕获异常，统一输出 JSON 错误，方便 Node 侧解析
    $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($ImagePath)) ([Windows.Storage.StorageFile]) # 打开图片文件
    $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream]) # 打开只读流
    $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder]) # 创建解码器

    # 创建 OCR 引擎：优先用户语言列表，失败回退简体中文，再回退英文
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() # 按系统用户语言创建
    if ($null -eq $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language('zh-Hans'))) } # 回退简体中文
    if ($null -eq $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language('en-US'))) } # 回退英文
    if ($null -eq $engine) { # 三种方式都失败说明系统没装 OCR 语言包
        @{ ok = $false; error = '系统未安装 OCR 语言包，请在 Windows 设置-语言中添加中文或英语的"光学字符识别"功能' } | ConvertTo-Json -Compress # 输出错误 JSON
        exit 1 # 非零退出码
    }

    # OCR 引擎有最大像素边长限制，超限图片先等比缩小，避免 RecognizeAsync 抛异常
    $max = [Windows.Media.Ocr.OcrEngine]::MaxImageDimension # 引擎支持的最大边长
    $w = $decoder.PixelWidth # 原图宽
    $h = $decoder.PixelHeight # 原图高
    if ($w -gt $max -or $h -gt $max) { # 任一边超限
        $scale = [Math]::Min($max / $w, $max / $h) # 计算等比缩放系数
        $transform = New-Object Windows.Graphics.Imaging.BitmapTransform # 创建缩放变换对象
        $transform.ScaledWidth = [uint32]($w * $scale) # 缩放后宽
        $transform.ScaledHeight = [uint32]($h * $scale) # 缩放后高
        # 带变换解码：BGRA8 预乘 alpha 是 OCR 引擎要求的像素格式
        $bitmap = Await ($decoder.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied, $transform, [Windows.Graphics.Imaging.ExifOrientationMode]::IgnoreExifOrientation, [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
    } else { # 未超限直接解码
        $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap]) # 解码为位图
    }

    $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult]) # 执行 OCR 识别
    @{ ok = $true; text = $result.Text } | ConvertTo-Json -Compress # 输出成功 JSON（中文会被转义为 \uXXXX，Node 解析无碍）
} catch { # 任何异常
    @{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress # 输出错误信息 JSON
    exit 1 # 非零退出码
}
