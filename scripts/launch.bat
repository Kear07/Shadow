@echo off
:: Shadow - entrada do Windows.
::
:: Este arquivo era um segundo boot, com a logica duplicada do start.ps1 e tres
:: furos: nao gerava o GHOST_AUTH_TOKEN (o ghost-server se recusa a subir sem ele),
:: nao recarregava o PATH depois do winget (go e node recem-instalados nao eram
:: encontrados na mesma sessao) e anunciava "All systems online" mesmo quando nada
:: tinha subido. Agora ele so chama o install.cmd, que instala o que falta, baixa
:: o repo se preciso, cria o atalho e inicia pelo start.ps1 -> shadow.exe.
call "%~dp0..\install.cmd" %*
