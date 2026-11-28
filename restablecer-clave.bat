@echo off
chcp 65001 >nul
title Restablecer contrasena - Sistema de Recepcion
cd /d "%~dp0"
set "NODE="
if exist "%~dp0node\node.exe" set "NODE=%~dp0node\node.exe"
if not defined NODE if exist "E:\node.exe" set "NODE=E:\node.exe"
if not defined NODE set "NODE=node"

"%NODE%" herramientas\restablecer-clave.js
echo.
echo Presione una tecla para cerrar.
pause >nul
