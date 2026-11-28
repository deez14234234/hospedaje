@echo off
chcp 65001 >nul
title Sistema de Recepcion del Hotel - NO CERRAR ESTA VENTANA
cd /d "%~dp0"

rem Busca Node: primero dentro del proyecto (carpeta node), luego en E:\, luego en el sistema.
set "NODE="
if exist "%~dp0node\node.exe" set "NODE=%~dp0node\node.exe"
if not defined NODE if exist "E:\node.exe" set "NODE=E:\node.exe"
if not defined NODE set "NODE=node"

rem Abre el navegador unos segundos despues de arrancar
start "" /b cmd /c "ping -n 4 127.0.0.1 >nul & start "" http://localhost:3000"

:arrancar
"%NODE%" servidor.js
if %errorlevel% equ 0 goto fin
echo.
echo El sistema se detuvo por un error. Se reiniciara solo en 10 segundos...
echo (Si no quiere que se reinicie, cierre esta ventana.)
ping -n 11 127.0.0.1 >nul
goto arrancar

:fin
echo.
echo Puede cerrar esta ventana.
pause >nul
