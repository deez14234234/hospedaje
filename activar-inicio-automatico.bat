@echo off
chcp 65001 >nul
title Activar inicio automatico
rem Crea un acceso directo a iniciar.bat en la carpeta "Inicio" de Windows del usuario actual.
rem Asi el sistema arranca solo (minimizado) cada vez que se enciende la PC y se inicia sesion.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s = (New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Startup') + '\Sistema Recepcion Hotel.lnk'); $s.TargetPath = '%~dp0iniciar.bat'; $s.WorkingDirectory = '%~dp0'; $s.WindowStyle = 7; $s.Description = 'Sistema de recepcion del hotel'; $s.Save()"
if %errorlevel% equ 0 (
  echo.
  echo LISTO: el sistema se abrira solo cada vez que encienda la PC.
  echo Para desactivarlo, use desactivar-inicio-automatico.bat
) else (
  echo.
  echo No se pudo crear el acceso directo. Vea LEEME.md para hacerlo a mano.
)
echo.
pause
