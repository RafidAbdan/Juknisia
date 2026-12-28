@echo off
title Juknisia
cd /d "%~dp0"
set ELECTRON_RUN_AS_NODE=
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js belum terpasang. Pasang dulu dari https://nodejs.org lalu jalankan file ini lagi.
  echo NODE_TIDAK_ADA > log-jalankan.txt
  pause
  exit /b 1
)
node -v > log-jalankan.txt
set PERLU_INSTALL=0
if not exist node_modules\electron\dist\electron.exe set PERLU_INSTALL=1
if not exist node_modules\pdf-lib set PERLU_INSTALL=1
rem penanda versi dependensi, naikkan angkanya kalau package.json berubah
if not exist node_modules\.juknisia-deps-2 set PERLU_INSTALL=1
if "%PERLU_INSTALL%"=="1" (
  echo Memasang dependensi untuk pertama kali atau setelah pembaruan, tunggu sebentar...
  call npm install >> log-jalankan.txt 2>&1
  if errorlevel 1 (
    echo npm install gagal, lihat log-jalankan.txt
    pause
    exit /b 1
  )
  echo ok > node_modules\.juknisia-deps-2
)
echo Menjalankan Juknisia... (jendela ini boleh dibiarkan)
call npm start >> log-jalankan.txt 2>&1
echo KODE_KELUAR=%errorlevel% >> log-jalankan.txt
if not "%errorlevel%"=="0" (
  echo Juknisia tertutup dengan error. Lihat log-jalankan.txt dan log-app.txt
  pause
)
