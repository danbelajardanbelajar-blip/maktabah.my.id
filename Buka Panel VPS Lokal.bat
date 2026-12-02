@echo off
setlocal
title VPS Mini cPanel Tunnel (8080, 8081, 8082)
set "SSH_KEY=%USERPROFILE%\.ssh\sumopod_ed25519_baru"

if not exist "%SSH_KEY%" (
  echo Key SSH tidak ditemukan: %SSH_KEY%
  pause
  exit /b 1
)

echo Menyiapkan SSH Tunnel ke VPS 43.173.50.61...
echo   - VPS Mini cPanel : http://localhost:8082
echo   - FileBrowser     : http://localhost:8080
echo   - Adminer MySQL   : http://localhost:8081
echo.
echo Biarkan jendela ini tetap terbuka selama Anda mengakses panel.
echo Tekan Ctrl+C untuk menutup tunnel.
echo.

start "" /b cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:8082"
ssh -N -L 8080:127.0.0.1:8080 -L 8081:127.0.0.1:8081 -L 8082:127.0.0.1:8082 -i "%SSH_KEY%" -o IdentitiesOnly=yes -o PreferredAuthentications=publickey -o ExitOnForwardFailure=yes ubuntu@43.173.50.61

if errorlevel 1 (
  echo.
  echo Koneksi tunnel terputus atau gagal. Pastikan port 8080/8081/8082 belum dipakai proses lain.
  pause
)
