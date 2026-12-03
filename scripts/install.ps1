# Shadow - instalador de um clique para Windows.
#
# Dentro do repo:   .\install.cmd            (duplo-clique)
# Do zero:          irm https://raw.githubusercontent.com/Kear07/Shadow/main/scripts/install.ps1 | iex
#
# O que faz, nesta ordem:
#   1. acha ou baixa o repo (ZIP do GitHub, sem Git)
#   2. instala Go e Node pelo winget quando faltam
#   3. atualiza o PATH da sessao (winget instala, mas o processo atual nao ve)
#   4. cria o atalho na Area de Trabalho
#   5. inicia o Shadow pelo start.ps1
#
# Parametros:
#   -Dir <pasta>    onde o repo fica (padrao: ~\Shadow)
#   -NoStart        para depois de instalar, sem iniciar
#   -NoShortcut     nao cria o atalho
#   -Check          so mostra o que faria, sem baixar nem instalar nada

[CmdletBinding()]
param(
    [string]$Dir = (Join-Path $HOME 'Shadow'),
    [switch]$NoStart,
    [switch]$NoShortcut,
    [switch]$Check
)

$ErrorActionPreference = 'Stop'

$Repo   = 'Kear07/Shadow'
$Branch = 'main'
$ZipUrl = "https://github.com/$Repo/archive/refs/heads/$Branch.zip"

function Say([string]$Msg, [string]$Color = 'Cyan') {
    Write-Host "[Shadow] $Msg" -ForegroundColor $Color
}

function Fail([string]$Msg) {
    Say $Msg 'Red'
    exit 1
}

function Have([string]$Cmd) {
    return [bool](Get-Command $Cmd -ErrorAction SilentlyContinue)
}

# winget instala em escopo de maquina; o processo atual fica com o PATH antigo.
function Update-SessionPath {
    $machine = [Environment]::GetEnvironmentVariable('Path', 'Machine')
    $user    = [Environment]::GetEnvironmentVariable('Path', 'User')
    $parts   = @($machine, $user, $env:Path) | Where-Object { $_ }
    $env:Path = ($parts -join ';')
}

function Ensure-Winget {
    if (Have 'winget') { return $true }
    Say "winget nao encontrado. Instale o App Installer pela Microsoft Store: https://aka.ms/getwinget" 'Red'
    return $false
}

function Ensure-Tool([string]$Cmd, [string]$Id, [string]$Url) {
    if (Have $Cmd) {
        Say "$Cmd ok" 'Green'
        return $true
    }
    Say "instalando $Cmd (winget: $Id)... isso pode pedir confirmacao do Windows"
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    & winget install --id $Id -e --source winget --silent --accept-package-agreements --accept-source-agreements | Out-Null
    $ErrorActionPreference = $previous
    Update-SessionPath
    if (Have $Cmd) {
        Say "$Cmd instalado" 'Green'
        return $true
    }
    Say "Nao consegui instalar $Cmd sozinho. Instale em $Url e rode de novo." 'Red'
    return $false
}

function Get-ShadowRepo {
    if (Test-Path (Join-Path $Dir 'server\go.mod')) {
        Say "repo ja esta em $Dir" 'Green'
        return
    }
    Say "baixando o Shadow para $Dir..."
    $zip = Join-Path $env:TEMP 'shadow-main.zip'
    $tmp = Join-Path $env:TEMP ('shadow-unzip-' + [guid]::NewGuid().ToString('N'))
    try {
        Invoke-WebRequest -Uri $ZipUrl -OutFile $zip -UseBasicParsing
        Expand-Archive -Path $zip -DestinationPath $tmp -Force
        $inner = Get-ChildItem -Path $tmp -Directory | Select-Object -First 1
        if (-not $inner) { Fail "o download veio vazio. Tente de novo." }
        New-Item -ItemType Directory -Force -Path $Dir | Out-Null
        Copy-Item -Path (Join-Path $inner.FullName '*') -Destination $Dir -Recurse -Force
        Say "repo pronto em $Dir" 'Green'
    }
    finally {
        if (Test-Path $zip) { Remove-Item $zip -Force -ErrorAction SilentlyContinue }
        if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
    }
}

# ---------------------------------------------------------------------------

Say "Shadow - instalador (Windows)" 'White'

# Rodando de dentro do repo: usa a pasta onde ele esta, nao ~\Shadow.
if ($PSScriptRoot -and -not $PSBoundParameters.ContainsKey('Dir')) {
    $fromScript = Split-Path -Parent $PSScriptRoot
    if (Test-Path (Join-Path $fromScript 'server\go.mod')) { $Dir = $fromScript }
}

if ($Check) {
    Say "checagem (nada sera baixado nem instalado)" 'White'
    Say "repo:    $Dir"
    Say "no lugar: $(Test-Path (Join-Path $Dir 'server\go.mod'))"
    Say "winget:  $(Have 'winget')"
    Say "go:      $(Have 'go')"
    Say "node:    $(Have 'node')"
    Say "npm:     $(Have 'npm')"
    exit 0
}

Get-ShadowRepo

$missing = @()
foreach ($tool in @('go', 'node')) {
    if (-not (Have $tool)) { $missing += $tool }
}
if ($missing.Count -gt 0) {
    Say ("faltam: " + ($missing -join ', '))
    if (-not (Ensure-Winget)) { Fail "Sem winget eu nao instalo Go e Node. Instale os dois e rode de novo." }
}

$ok = $true
$ok = (Ensure-Tool 'go'   'GoLang.Go'       'https://go.dev/dl/') -and $ok
$ok = (Ensure-Tool 'node' 'OpenJS.NodeJS.LTS' 'https://nodejs.org/') -and $ok
if (-not $ok) { Fail "Faltou uma dependencia. Resolva acima e rode de novo." }

if (-not $NoShortcut) {
    $shortcut = Join-Path $Dir 'scripts\install-shortcut.ps1'
    if (Test-Path $shortcut) {
        try {
            & $shortcut
        }
        catch {
            Say "atalho nao criado: $($_.Exception.Message)" 'Yellow'
        }
    }
}

if ($NoStart) {
    Say "Tudo pronto. Para abrir: $Dir\start.cmd" 'Green'
    exit 0
}

Say "iniciando o Shadow..." 'White'
Push-Location $Dir
try {
    & (Join-Path $Dir 'start.ps1')
}
finally {
    Pop-Location
}
