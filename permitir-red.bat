@echo off
chcp 65001 >nul
title Permitir acceso desde la red
rem Abre el puerto 3000 en el Firewall de Windows para que otros equipos de la red puedan entrar.
rem Debe ejecutarse como administrador: clic derecho > "Ejecutar como administrador".
net session >nul 2>&1
if %errorlevel% neq 0 (
  echo.
  echo Este archivo necesita permisos de administrador.
  echo Cierre esta ventana, haga CLIC DERECHO sobre permitir-red.bat
  echo y elija "Ejecutar como administrador".
  echo.
  pause
  exit /b 1
)
netsh advfirewall firewall delete rule name="Sistema Recepcion Hotel (puerto 3000)" >nul 2>&1
netsh advfirewall firewall add rule name="Sistema Recepcion Hotel (puerto 3000)" dir=in action=allow protocol=TCP localport=3000 profile=any
if %errorlevel% equ 0 (
  echo.
  echo LISTO: otros equipos de la red ya pueden entrar al sistema.
) else (
  echo.
  echo No se pudo crear la regla del firewall.
)
echo.
pause
