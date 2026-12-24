$ErrorActionPreference = "Stop"

Write-Host "==> Dang build ClipMini Studio (production)..." -ForegroundColor Cyan
npm run build
if ($LASTEXITCODE -ne 0) {
  throw "Build that bai!"
}

$outDir = Join-Path $PSScriptRoot "..\release"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$zipPath = Join-Path $outDir "ClipMini-Studio-web.zip"
if (Test-Path $zipPath) {
  Remove-Item -Force $zipPath
}

Write-Host "==> Dang dong goi dist/ thanh $zipPath ..." -ForegroundColor Cyan
Compress-Archive -Path (Join-Path $PSScriptRoot "..\dist\*") -DestinationPath $zipPath -CompressionLevel Optimal

$sizeKB = [math]::Round((Get-Item $zipPath).Length / 1KB, 1)
Write-Host "==> HOAN TAT! File dong goi: $zipPath ($sizeKB KB)" -ForegroundColor Green
Write-Host "    Keo tha thu muc dist/ hoac file .zip len Netlify Drop / Cloudflare Pages de lay link dung ngay!" -ForegroundColor Yellow
