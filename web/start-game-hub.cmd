@echo off
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0GameHub.ps1"
start "" "%~dp0GameHub.html"
