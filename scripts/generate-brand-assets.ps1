$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$root = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$assets = Join-Path $root "assets"
$icons = Join-Path $assets "icons"
$patterns = Join-Path $assets "patterns"
$iconSourcePath = Join-Path (Join-Path $assets "source") "icon.png"
$patternSourcePath = Join-Path (Join-Path $assets "source") "shape.png"
New-Item -ItemType Directory -Force -Path $icons, $patterns | Out-Null
foreach ($sourcePath in @($iconSourcePath, $patternSourcePath)) {
  if (-not (Test-Path -LiteralPath $sourcePath)) {
    throw "صورة المصدر غير موجودة: $sourcePath"
  }
}

$iconSource = [System.Drawing.Bitmap]::FromFile($iconSourcePath)
$patternSource = [System.Drawing.Bitmap]::FromFile($patternSourcePath)
try {
  if ($iconSource.Width -ne $iconSource.Height) {
    throw "يجب أن تكون صورة icon.png مربعة: $($iconSource.Width)x$($iconSource.Height)"
  }
  if ($patternSource.Width -ne 1536 -or $patternSource.Height -ne 1024) {
    throw "مقاس لوحة الزخارف غير متوقع: $($patternSource.Width)x$($patternSource.Height)"
  }

  # قصّ عينة هندسية من لوحة الزخارف، ثم جعل الخلفية الخضراء شفافة لإعادة استخدامها بهدوء.
  $crop = New-Object System.Drawing.Rectangle(622, 358, 292, 292)
  $pattern = New-Object System.Drawing.Bitmap($crop.Width, $crop.Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  for ($y = 0; $y -lt $crop.Height; $y++) {
    for ($x = 0; $x -lt $crop.Width; $x++) {
      $pixel = $patternSource.GetPixel($crop.X + $x, $crop.Y + $y)
      $distance = [Math]::Sqrt(
        [Math]::Pow([int]$pixel.R - 1, 2) +
        [Math]::Pow([int]$pixel.G - 77, 2) +
        [Math]::Pow([int]$pixel.B - 35, 2)
      )
      $alpha = [Math]::Min(150, [Math]::Max(0, [int](($distance - 34) * 1.8)))
      $pattern.SetPixel($x, $y, [System.Drawing.Color]::FromArgb($alpha, $pixel.R, $pixel.G, $pixel.B))
    }
  }
  $pattern.Save((Join-Path $patterns "ornament-tile.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $pattern.Dispose()

  function Save-AppIcon([int]$Size, [string]$FileName, [double]$ArtworkScale, [string]$Background) {
    $bitmap = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $graphics.Clear([System.Drawing.ColorTranslator]::FromHtml($Background))

    $targetSize = [int][Math]::Round($Size * $ArtworkScale)
    $offset = [int][Math]::Round(($Size - $targetSize) / 2)
    $graphics.DrawImage($iconSource, $offset, $offset, $targetSize, $targetSize)
    $graphics.Dispose()
    $bitmap.Save((Join-Path $icons $FileName), [System.Drawing.Imaging.ImageFormat]::Png)
    if ($FileName -eq "favicon-32.png") {
      $handle = $bitmap.GetHicon()
      try {
        $icon = [System.Drawing.Icon]::FromHandle($handle)
        $stream = [System.IO.File]::Create((Join-Path $icons "favicon.ico"))
        try { $icon.Save($stream) } finally { $stream.Dispose(); $icon.Dispose() }
      } finally {
        [void][BrandIconNative]::DestroyIcon($handle)
      }
    }
    $bitmap.Dispose()
  }

  if (-not ([System.Management.Automation.PSTypeName]"BrandIconNative").Type) {
    Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class BrandIconNative {
  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool DestroyIcon(IntPtr handle);
}
"@
  }

  Save-AppIcon 16 "favicon-16.png" 0.88 "#0B3D2E"
  Save-AppIcon 32 "favicon-32.png" 0.88 "#0B3D2E"
  Save-AppIcon 180 "apple-touch-icon.png" 0.88 "#0B3D2E"
  Save-AppIcon 192 "icon-192.png" 0.88 "#0B3D2E"
  Save-AppIcon 512 "icon-512.png" 0.88 "#0B3D2E"
  Save-AppIcon 192 "icon-maskable-192.png" 0.56 "#0B3D2E"
  Save-AppIcon 512 "icon-maskable-512.png" 0.56 "#0B3D2E"
  Write-Output "تم إنشاء الزخرفة داخل $patterns وأيقونات PWA وfavicon داخل $icons"
} finally {
  if ($pattern) { $pattern.Dispose() }
  $iconSource.Dispose()
  $patternSource.Dispose()
}
