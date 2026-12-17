@echo off
chcp 65001 >nul
title UTS PDF Studio
echo ===================================================
echo   جاري تشغيل برنامج UTS PDF Studio للكمبيوتر والجوال
echo ===================================================
cd /d "%~dp0"
start "" "http://localhost:5173"
npm run dev
pause
