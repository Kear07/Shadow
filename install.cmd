@echo off
:: Shadow - instalador de um clique (Windows).
:: Duplo-clique aqui: instala Go e Node se faltarem, baixa o repo se preciso,
:: cria o atalho na Area de Trabalho e inicia o Shadow.
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install.ps1" %*
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" (
  echo.
  echo [Shadow] Falhou. Leia as mensagens acima.
  pause
)
exit /b %RC%
