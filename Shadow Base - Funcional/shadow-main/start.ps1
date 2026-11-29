# Shadow — entrypoint principal (Windows)
# ────────────────────────────────────────
# Builda o launcher nativo se não existe, depois roda no Windows Terminal
# (cai no cmd.exe se Windows Terminal não estiver instalado).
#
# Uso:
#   .\start.ps1            → modo normal
#   .\start.ps1 -Rebuild   → força rebuild do launcher
#   .\start.ps1 -NoTerminal → roda direto na janela atual

[CmdletBinding()]
param(
    [switch]$Rebuild,
    [switch]$NoTerminal
)

$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
$Launcher = Join-Path $Root 'shadow.exe'
$LauncherSrc = Join-Path $Root 'cmd\shadow-launcher'

# ── Build do launcher se necessário ─────────────────────────────
$needsBuild = $Rebuild -or -not (Test-Path $Launcher)
if (-not $needsBuild) {
    # Rebuild se o source foi modificado depois do binário
    $binTime = (Get-Item $Launcher).LastWriteTime
    $srcTime = (Get-ChildItem $LauncherSrc -Filter *.go |
                Sort-Object LastWriteTime -Descending |
                Select-Object -First 1).LastWriteTime
    if ($srcTime -gt $binTime) { $needsBuild = $true }
}

if ($needsBuild) {
    Write-Host "Building launcher..." -ForegroundColor Cyan
    if (-not (Get-Command go -ErrorAction SilentlyContinue)) {
        Write-Host "Go nao encontrado. Instale: https://go.dev/dl/" -ForegroundColor Red
        exit 1
    }
    Push-Location $LauncherSrc
    try {
        & go build -ldflags='-s -w' -o $Launcher .
        if ($LASTEXITCODE -ne 0) { throw "go build falhou" }
    } finally { Pop-Location }
    Write-Host "Launcher pronto." -ForegroundColor Green
}

# ── Execução ────────────────────────────────────────────────────
$wt = Get-Command wt.exe -ErrorAction SilentlyContinue

if ($NoTerminal -or -not $wt) {
    & $Launcher
} else {
    # Windows Terminal: UTF-8 nativo + ANSI completo, sem o visual quebrado do cmd.exe
    & $wt.Path -d $Root --title 'Shadow' $Launcher
}
