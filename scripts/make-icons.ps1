# Génère les icônes de l'application (PNG + ICO multi-tailles) sans dépendance externe.
# L'icône reprend le motif de la treemap : des rectangles aux 4 couleurs du moteur de règles.
Add-Type -AssemblyName System.Drawing

$outDir = Join-Path $PSScriptRoot "..\src-tauri\icons"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

function New-AppBitmap([int]$size) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.Clear([System.Drawing.Color]::Transparent)

    $u = $size / 32.0
    $radius = [Math]::Max(2, [int](6 * $u))

    # Fond arrondi sombre
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $radius * 2
    $path.AddArc(0, 0, $d, $d, 180, 90)
    $path.AddArc($size - $d, 0, $d, $d, 270, 90)
    $path.AddArc($size - $d, $size - $d, $d, $d, 0, 90)
    $path.AddArc(0, $size - $d, $d, $d, 90, 90)
    $path.CloseFigure()
    $bg = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 13, 17, 26))
    $g.FillPath($bg, $path)

    # Rectangles de la treemap : x, y, w, h (en unités de 32) + couleur
    $cells = @(
        @(3,  3,  15, 15, 59,  130, 246),  # bleu   (neutre)
        @(19, 3,  10, 8,  229, 72,  77),   # rouge  (système)
        @(19, 12, 10, 6,  245, 165, 36),   # orange (programmes)
        @(3,  19, 8,  10, 48,  164, 108),  # vert   (temporaires)
        @(12, 19, 17, 10, 59,  130, 246)   # bleu
    )
    foreach ($c in $cells) {
        $brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, $c[4], $c[5], $c[6]))
        $g.FillRectangle($brush, [float]($c[0] * $u), [float]($c[1] * $u), [float]($c[2] * $u), [float]($c[3] * $u))
        $brush.Dispose()
    }

    $g.Dispose()
    $bg.Dispose()
    $path.Dispose()
    return $bmp
}

function Save-Png([System.Drawing.Bitmap]$bmp, [string]$file) {
    $bmp.Save($file, [System.Drawing.Imaging.ImageFormat]::Png)
    Write-Host "  icons/$([System.IO.Path]::GetFileName($file))"
}

Write-Host "Génération des icônes :"
$targets = @{ "32x32.png" = 32; "128x128.png" = 128; "128x128@2x.png" = 256; "icon.png" = 512;
              "Square30x30Logo.png" = 30; "Square44x44Logo.png" = 44; "Square71x71Logo.png" = 71;
              "Square89x89Logo.png" = 89; "Square107x107Logo.png" = 107; "Square142x142Logo.png" = 142;
              "Square150x150Logo.png" = 150; "Square284x284Logo.png" = 284; "Square310x310Logo.png" = 310;
              "StoreLogo.png" = 50 }
foreach ($name in $targets.Keys) {
    $bmp = New-AppBitmap $targets[$name]
    Save-Png $bmp (Join-Path $outDir $name)
    $bmp.Dispose()
}

# --- ICO multi-tailles (entrées PNG, supportées depuis Windows Vista) ---
$icoSizes = @(16, 24, 32, 48, 64, 128, 256)
$pngs = @()
foreach ($s in $icoSizes) {
    $bmp = New-AppBitmap $s
    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $pngs += , @{ size = $s; bytes = $ms.ToArray() }
    $ms.Dispose()
    $bmp.Dispose()
}

$icoPath = Join-Path $outDir "icon.ico"
$fs = [System.IO.File]::Create($icoPath)
$bw = New-Object System.IO.BinaryWriter($fs)
$bw.Write([UInt16]0)                 # reserved
$bw.Write([UInt16]1)                 # type = icon
$bw.Write([UInt16]$pngs.Count)
$offset = 6 + (16 * $pngs.Count)
foreach ($p in $pngs) {
    $dim = if ($p.size -ge 256) { 0 } else { $p.size }
    $bw.Write([Byte]$dim)            # largeur (0 = 256)
    $bw.Write([Byte]$dim)            # hauteur
    $bw.Write([Byte]0)               # palette
    $bw.Write([Byte]0)               # reserved
    $bw.Write([UInt16]1)             # plans
    $bw.Write([UInt16]32)            # bits par pixel
    $bw.Write([UInt32]$p.bytes.Length)
    $bw.Write([UInt32]$offset)
    $offset += $p.bytes.Length
}
foreach ($p in $pngs) { $bw.Write($p.bytes) }
$bw.Flush(); $bw.Close(); $fs.Close()
Write-Host "  icons/icon.ico ($($pngs.Count) tailles)"
