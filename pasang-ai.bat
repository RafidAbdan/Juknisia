@echo off
title Juknisia - Pasang AI lokal (Ollama + Qwen 2.5 7B)
cd /d "%~dp0"
echo MULAI %date% %time% > log-ai.txt
set "OLLAMA=%LOCALAPPDATA%\Programs\Ollama\ollama.exe"

if exist "%OLLAMA%" goto sudah_ada
where ollama >nul 2>nul && (for /f "delims=" %%i in ('where ollama') do set "OLLAMA=%%i") && goto sudah_ada

echo [1/3] Memasang Ollama dari sumber resmi lewat winget (sekitar 1 GB)...
echo       Kalau muncul jendela izin Windows (UAC), klik Yes.
echo LANGKAH1 pasang ollama >> log-ai.txt
winget install -e --id Ollama.Ollama --accept-source-agreements --accept-package-agreements >> log-ai.txt 2>&1
if not exist "%OLLAMA%" (
  echo GAGAL_PASANG >> log-ai.txt
  echo Ollama gagal dipasang. Lihat log-ai.txt
  pause
  exit /b 1
)

:sudah_ada
echo OLLAMA_ADA "%OLLAMA%" >> log-ai.txt
echo [2/3] Menyalakan Ollama...
"%OLLAMA%" list >nul 2>nul
if errorlevel 1 (
  start "" /min "%OLLAMA%" serve
  timeout /t 6 /nobreak >nul
)
"%OLLAMA%" list >> log-ai.txt 2>&1

echo [3/3] Mengunduh model qwen2.5:7b (sekitar 4,7 GB, bisa beberapa menit)...
echo LANGKAH3 pull qwen2.5:7b >> log-ai.txt
"%OLLAMA%" pull qwen2.5:7b
if errorlevel 1 (
  echo GAGAL_PULL >> log-ai.txt
  echo Unduhan model gagal. Coba jalankan file ini lagi.
  pause
  exit /b 1
)
"%OLLAMA%" list >> log-ai.txt 2>&1
echo SELESAI %date% %time% >> log-ai.txt
echo.
echo Selesai! Buka Juknisia, masuk Pengaturan, lalu pilih model qwen2.5:7b.
pause
