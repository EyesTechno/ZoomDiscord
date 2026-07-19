Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Drawing

$publicDir = Join-Path $PSScriptRoot "..\public"
$publicDir = [System.IO.Path]::GetFullPath($publicDir)
[System.IO.Directory]::CreateDirectory($publicDir) | Out-Null

function New-RoundedPath([float]$x, [float]$y, [float]$width, [float]$height, [float]$radius) {
  $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
  $diameter = $radius * 2
  $path.AddArc($x, $y, $diameter, $diameter, 180, 90)
  $path.AddArc($x + $width - $diameter, $y, $diameter, $diameter, 270, 90)
  $path.AddArc($x + $width - $diameter, $y + $height - $diameter, $diameter, $diameter, 0, 90)
  $path.AddArc($x, $y + $height - $diameter, $diameter, $diameter, 90, 90)
  $path.CloseFigure()
  return $path
}

function New-ZoomDiscordIcon([int]$size, [bool]$maskable, [string]$outputPath) {
  $bitmap = [System.Drawing.Bitmap]::new($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $bitmap.SetResolution(96, 96)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $graphics.Clear($(if ($maskable) { [System.Drawing.Color]::FromArgb(255, 11, 12, 15) } else { [System.Drawing.Color]::Transparent }))

  $outerInset = if ($maskable) { 0 } else { [Math]::Max(1, [Math]::Round($size * 0.025)) }
  $outerSize = $size - ($outerInset * 2)
  $outerRadius = [Math]::Max(2, $size * 0.22)
  $outerPath = New-RoundedPath $outerInset $outerInset $outerSize $outerSize $outerRadius
  $outerBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 11, 12, 15))
  $graphics.FillPath($outerBrush, $outerPath)

  # The central mark stays inside the 80% maskable safe zone.
  $markInset = if ($maskable) { $size * 0.22 } else { $size * 0.14 }
  $markSize = $size - ($markInset * 2)
  $markRadius = [Math]::Max(2, $size * 0.15)
  $markPath = New-RoundedPath $markInset $markInset $markSize $markSize $markRadius
  $limeBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(255, 168, 255, 62))
  $graphics.FillPath($limeBrush, $markPath)

  $penWidth = [Math]::Max(1.6, $size * 0.085)
  $zPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(255, 11, 12, 15), $penWidth)
  $zPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $zPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $zPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $left = $markInset + ($markSize * 0.27)
  $right = $markInset + ($markSize * 0.73)
  $top = $markInset + ($markSize * 0.29)
  $bottom = $markInset + ($markSize * 0.71)
  $graphics.DrawLines($zPen, @(
    [System.Drawing.PointF]::new($left, $top),
    [System.Drawing.PointF]::new($right, $top),
    [System.Drawing.PointF]::new($left, $bottom),
    [System.Drawing.PointF]::new($right, $bottom)
  ))

  $bitmap.Save($outputPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $zPen.Dispose()
  $limeBrush.Dispose()
  $markPath.Dispose()
  $outerBrush.Dispose()
  $outerPath.Dispose()
  $graphics.Dispose()
  $bitmap.Dispose()
}

$standardIcons = @(
  @{ Size = 16; Name = "favicon-16x16.png" },
  @{ Size = 32; Name = "favicon-32x32.png" },
  @{ Size = 48; Name = "favicon-48x48.png" },
  @{ Size = 180; Name = "apple-touch-icon.png" },
  @{ Size = 192; Name = "icon-192x192.png" },
  @{ Size = 512; Name = "icon-512x512.png" }
)

foreach ($icon in $standardIcons) {
  New-ZoomDiscordIcon $icon.Size $false (Join-Path $publicDir $icon.Name)
}

New-ZoomDiscordIcon 192 $true (Join-Path $publicDir "icon-maskable-192x192.png")
New-ZoomDiscordIcon 512 $true (Join-Path $publicDir "icon-maskable-512x512.png")

# Build a multi-resolution ICO containing 16, 32 and 48 px PNG frames.
$frames = @(16, 32, 48) | ForEach-Object {
  $path = Join-Path $publicDir ("favicon-{0}x{0}.png" -f $_)
  [PSCustomObject]@{ Size = $_; Bytes = [System.IO.File]::ReadAllBytes($path) }
}

$icoPath = Join-Path $publicDir "favicon.ico"
$stream = [System.IO.File]::Open($icoPath, [System.IO.FileMode]::Create)
$writer = [System.IO.BinaryWriter]::new($stream)
$writer.Write([UInt16]0)
$writer.Write([UInt16]1)
$writer.Write([UInt16]$frames.Count)
$offset = 6 + (16 * $frames.Count)
foreach ($frame in $frames) {
  $writer.Write([byte]$frame.Size)
  $writer.Write([byte]$frame.Size)
  $writer.Write([byte]0)
  $writer.Write([byte]0)
  $writer.Write([UInt16]1)
  $writer.Write([UInt16]32)
  $writer.Write([UInt32]$frame.Bytes.Length)
  $writer.Write([UInt32]$offset)
  $offset += $frame.Bytes.Length
}
foreach ($frame in $frames) { $writer.Write($frame.Bytes) }
$writer.Dispose()
$stream.Dispose()

Write-Output "Generated normalized icon set in $publicDir"
