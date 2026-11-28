@echo off
chcp 65001 >nul
title Desactivar inicio automatico
powershell -NoProfile -ExecutionPolicy Bypass -Command "$f = [Environment]::GetFolderPath('Startup') + '\Sistema Recepcion Hotel.lnk'; if (Test-Path $f) { Remove-Item $f; 'LISTO: el sistema ya no se abrira solo al encender la PC.' } else { 'El inicio automatico no estaba activado.' }"
echo.
pause
