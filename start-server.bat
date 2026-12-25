@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ==================================================
echo   樂學英文 - 本機預覽伺服器啟動中...
echo ==================================================
echo.
echo   請在瀏覽器開啟： http://localhost:8000
echo   （手機／平板同 Wi-Fi 可開啟： http://您的電腦IP:8000）
echo   按 Ctrl + C 可隨時關閉伺服器。
echo.

start "" "http://localhost:8000"
python -m http.server 8000

if errorlevel 1 (
  echo.
  echo [提示] 找不到 python 指令，嘗試改用 py 指令...
  py -m http.server 8000
)

pause
