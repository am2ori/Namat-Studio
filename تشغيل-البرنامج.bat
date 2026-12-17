@echo off
chcp 65001 >nul
title ستوديو نمط — Namat Studio
echo ===================================================
echo   جاري تشغيل ستوديو نمط (Namat Studio)
echo ===================================================
cd /d "%~dp0"
start "" "http://127.0.0.1:4173"
npm run preview
pause
