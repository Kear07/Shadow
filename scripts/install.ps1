# Shadow - instalador de um clique para Windows.
#
# Dentro do repo: .\install.cmd (duplo-clique)
# Do zero: irm https://raw.githubusercontent.com/Kear07/Shadow/main/scripts/install.ps1 | iex
#
# O que faz, nesta ordem:
# 1. acha ou baixa o repositorio (ZIP do GitHub, sem Git)
# 2. instala Go e Node pelo winget quando faltam
# 3. atualiza o PATH da sessao (o winget instala, mas o processo atual nao ve)
# 4. cria o atalho na Area de Trabalho
# 5. inicia o Shadow
#
# Parametros:
# -Dir <pasta>  onde o repo fica (padrao: ~\Shadow)
# -NoStart      para depois de instalar, sem iniciar
# -NoShortcut   nao cria o atalho
# -Check        so mostra o que faria, sem baixar nem instalar nada
[CmdletBinding()]
param(
  [string]$Dir = (Join-Path $HOME 'Shadow'),
  [switch]$NoStart,
  [switch]$NoShortcut,
  [switch]$Check
)

$ErrorActionPreference = 'Stop'
$Repo = 'Kear07/Shadow'
$Branch = 'main'
$ZipUrl = "https://github.com/$Repo/archive/refs/heads/$Branch.zip"
$Total = 5
$StepIndex = 0
$StepStart = Get-Date
$Started = Get-Date

function Banner {
  $frame = '  +----------------------------------------------------------+'
  $art = @(
    '   ███████╗██╗  ██╗ █████╗ ██████╗  ██████╗ ██╗    ██╗    ',
    '   ██╔════╝██║  ██║██╔══██╗██╔══██╗██╔═══██╗██║    ██║    ',
    '   ███████╗███████║███████║██║  ██║██║   ██║██║ █╗ ██║    ',
    '   ╚════██║██╔══██║██╔══██║██║  ██║██║   ██║██║███╗██║    ',
    '   ███████║██║  ██║██║  ██║██████╔╝╚██████╔╝╚███╔███╔╝    ',
    '   ╚══════╝╚═╝  ╚═╝╚═╝  ╚═╝╚═════╝  ╚═════╝  ╚══╝╚══╝     '
  )
  Write-Host ''
  Write-Host $frame -ForegroundColor DarkGray
  foreach ($l in $art) {
    Write-Host ('  |' + $l) -ForegroundColor Red -NoNewline
    Write-Host '|' -ForegroundColor DarkGray
  }
  Write-Host ('  |' + '                                                 v2.1.0   ') -ForegroundColor DarkGray -NoNewline
  Write-Host '|' -ForegroundColor DarkGray
  Write-Host $frame -ForegroundColor DarkGray
  Write-Host ''
}

function Step([string]$Msg) {
  $script:StepIndex++
  $el = [int]((Get-Date) - $script:Started).TotalSeconds
  $bar = ('#' * $script:StepIndex).PadRight($script:Total, '-')
  Write-Host ''
  Write-Host ("  [" + $bar + "] " + $script:StepIndex + "/" + $script:Total + "  " + $Msg + "  (" + $el + "s)") -ForegroundColor Cyan
  $script:StepStart = Get-Date
}

function Doing([string]$Msg) {
  $el = [int]((Get-Date) - $script:StepStart).TotalSeconds
  Write-Host ("     ... " + $Msg + "  (" + $el + "s)") -ForegroundColor DarkGray
}

function Ok([string]$Msg) {
  $el = [int]((Get-Date) - $script:StepStart).TotalSeconds
  Write-Host ("     ok  " + $Msg + "  (" + $el + "s)") -ForegroundColor Green
}

function Warn([string]$Msg) {
  Write-Host ("     !!  " + $Msg) -ForegroundColor Yellow
}

function Fail([string]$Msg) {
  Write-Host ("     xx  " + $Msg) -ForegroundColor Red
  Write-Host ''
  exit 1
}

function Have([string]$Cmd) {
  return [bool](Get-Command $Cmd -ErrorAction SilentlyContinue)
}

# O winget instala em escopo de maquina; o processo atual fica com o PATH antigo.
function Update-SessionPath {
  $machine = [Environment]::GetEnvironmentVariable('Path', 'Machine')
  $user = [Environment]::GetEnvironmentVariable('Path', 'User')
  $parts = @($machine, $user, $env:Path) | Where-Object { $_ }
  $env:Path = ($parts -join ';')
}

function Ensure-Winget {
  if (Have 'winget') { return $true }
  Warn "winget nao encontrado. Instale o App Installer pela Microsoft Store: https://aka.ms/getwinget"
  return $false
}

function Ensure-Tool([string]$Cmd, [string]$Id, [string]$Url) {
  if (Have $Cmd) {
    Ok "$Cmd ja instalado"
    return $true
  }
  Doing "instalando $Cmd pelo winget ($Id). Isso pode pedir confirmacao do Windows."
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  & winget install --id $Id -e --source winget --silent --accept-package-agreements --accept-source-agreements | Out-Null
  $ErrorActionPreference = $previous
  Update-SessionPath
  if (Have $Cmd) {
    Ok "$Cmd instalado"
    return $true
  }
  Warn "Nao consegui instalar $Cmd sozinho. Instale em $Url e rode de novo."
  return $false
}

function Get-ShadowRepo {
  if (Test-Path (Join-Path $Dir 'server\go.mod')) {
    Ok "o repositorio ja esta em $Dir"
    return
  }
  Doing "baixando o Shadow para $Dir"
  $zip = Join-Path $env:TEMP 'shadow-main.zip'
  $tmp = Join-Path $env:TEMP ('shadow-unzip-' + [guid]::NewGuid().ToString('N'))
  try {
    Invoke-WebRequest -Uri $ZipUrl -OutFile $zip -UseBasicParsing
    Doing "extraindo o ZIP"
    Expand-Archive -Path $zip -DestinationPath $tmp -Force
    $inner = Get-ChildItem -Path $tmp -Directory | Select-Object -First 1
    if (-not $inner) { Fail "o download veio vazio. Tente de novo." }
    New-Item -ItemType Directory -Force -Path $Dir | Out-Null
    Copy-Item -Path (Join-Path $inner.FullName '*') -Destination $Dir -Recurse -Force
    Ok "repositorio pronto em $Dir"
  }
  finally {
    if (Test-Path $zip) { Remove-Item $zip -Force -ErrorAction SilentlyContinue }
    if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
  }
}

Banner
Write-Host "  Shadow - instalador para Windows" -ForegroundColor White
Write-Host "  destino: $Dir" -ForegroundColor DarkGray

# Rodando de dentro do repo: usa a pasta onde ele esta, nao ~\Shadow.
if ($PSScriptRoot -and -not $PSBoundParameters.ContainsKey('Dir')) {
  $fromScript = Split-Path -Parent $PSScriptRoot
  if (Test-Path (Join-Path $fromScript 'server\go.mod')) { $Dir = $fromScript }
}

if ($Check) {
  Write-Host ''
  Write-Host "  checagem: nada sera baixado nem instalado" -ForegroundColor White
  Write-Host "  repositorio: $Dir (no lugar: $(Test-Path (Join-Path $Dir 'server\go.mod')))"
  Write-Host "  winget: $(Have 'winget')  go: $(Have 'go')  node: $(Have 'node')  npm: $(Have 'npm')"
  exit 0
}

Step "procurando o repositorio"
Get-ShadowRepo

Step "conferindo Go e Node"
$missing = @()
foreach ($tool in @('go', 'node')) {
  if (-not (Have $tool)) { $missing += $tool }
}
if ($missing.Count -gt 0) {
  Doing ("faltam: " + ($missing -join ', '))
  if (-not (Ensure-Winget)) { Fail "Sem o winget eu nao instalo Go e Node. Instale os dois e rode de novo." }
} else {
  Ok "Go e Node ja estao no PATH"
}

Step "instalando o que falta"
$ok = $true
$ok = (Ensure-Tool 'go' 'GoLang.Go' 'https://go.dev/dl/') -and $ok
$ok = (Ensure-Tool 'node' 'OpenJS.NodeJS.LTS' 'https://nodejs.org/') -and $ok
if (-not $ok) { Fail "Faltou uma dependencia. Resolva acima e rode de novo." }

Step "criando o atalho na Area de Trabalho"
if ($NoShortcut) {
  Doing "atalho pulado (-NoShortcut)"
} else {
  $shortcut = Join-Path $Dir 'scripts\install-shortcut.ps1'
  if (Test-Path $shortcut) {
    try {
      & $shortcut
      Ok "atalho criado"
    } catch {
      Warn "atalho nao criado: $($_.Exception.Message)"
    }
  } else {
    Warn "install-shortcut.ps1 nao encontrado em $Dir"
  }
}

Step "iniciando o Shadow"
if ($NoStart) {
  Ok "tudo pronto. Para abrir depois: $Dir\install.cmd"
  exit 0
}
Doing "compilando o launcher e subindo os servidores (a primeira vez demora)"
Push-Location $Dir
try {
  & (Join-Path $Dir 'start.ps1')
}
finally {
  Pop-Location
}
