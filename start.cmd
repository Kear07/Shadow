@echo off
:: Shadow - wrapper interno do Windows. O usuario entra pelo install.cmd.
:: Chama o start.ps1 com bypass de execution policy.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
