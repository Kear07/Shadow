# Cria atalho "Shadow" no Desktop apontando pra start.cmd
# Uso: .\scripts\install-shortcut.ps1

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Target = Join-Path $Root 'start.cmd'
$Desktop = [Environment]::GetFolderPath('Desktop')
$Lnk = Join-Path $Desktop 'Shadow.lnk'

if (-not (Test-Path $Target)) {
    Write-Host "start.cmd nao encontrado em $Root" -ForegroundColor Red
    exit 1
}

$shell = New-Object -ComObject WScript.Shell
$sc = $shell.CreateShortcut($Lnk)
$sc.TargetPath = $Target
$sc.WorkingDirectory = $Root
$sc.WindowStyle = 1
$sc.Description = 'Shadow — AI Agent'

# Tenta usar um .ico se existir em assets/
$ico = Join-Path $Root 'assets\shadow.ico'
if (Test-Path $ico) { $sc.IconLocation = $ico }

$sc.Save()
Write-Host "Atalho criado: $Lnk" -ForegroundColor Green
