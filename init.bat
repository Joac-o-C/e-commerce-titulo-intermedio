@echo off
rem Prepara y levanta todo el proyecto: init.bat (o doble clic)
rem
rem Si no arranca:
rem - "Falta Node.js": instalar la version 24 desde https://nodejs.org y abrir
rem   una terminal nueva.
rem - La ventana se cierra enseguida: abrir cmd en esta carpeta y correr
rem   init.bat desde ahi para poder leer el error.
rem Por cualquier otro error, ver TROUBLESHOOTING en scripts\init.mjs.

setlocal
rem UTF-8, para que se vean bien los acentos.
chcp 65001 >nul

where node >nul 2>nul
if errorlevel 1 (
  echo ERROR: Falta Node.js. Instalar la version 24 desde https://nodejs.org
  pause
  exit /b 1
)

node "%~dp0scripts\init.mjs"
if errorlevel 1 (
  pause
  exit /b 1
)
