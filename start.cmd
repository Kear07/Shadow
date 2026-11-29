@echo off
:: Shadow — wrapper para duplo-clique no Windows.
:: Chama start.ps1 com bypass de execution policy.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
