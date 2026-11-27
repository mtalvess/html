@echo off
REM ==========================================================================
REM MXQ OS - FASE 1 - Coleta de diagnóstico (Windows)
REM Uso:  coletar.bat 192.168.0.50      (IP da TV Box, ADB por rede)
REM       coletar.bat                   (se já estiver conectado via USB/ADB)
REM Requer: Android Platform Tools (adb.exe) no PATH ou nesta pasta.
REM O script no aparelho é SOMENTE LEITURA.
REM ==========================================================================
setlocal
cd /d "%~dp0"

where adb >nul 2>nul
if errorlevel 1 (
  if not exist adb.exe (
    echo [ERRO] adb nao encontrado. Baixe o "SDK Platform-Tools" oficial do Google
    echo        e coloque adb.exe nesta pasta ou no PATH.
    exit /b 1
  )
)

if not "%~1"=="" (
  echo Conectando em %~1:5555 ...
  adb connect %~1:5555
)

echo.
echo Dispositivos conectados:
adb devices
echo.
echo Se aparecer "unauthorized", aceite a autorizacao de depuracao na TV e rode de novo.
echo.

adb push mxq_diag.sh /data/local/tmp/mxq_diag.sh
if errorlevel 1 (
  echo [ERRO] Falha ao enviar o script. Verifique a conexao ADB.
  exit /b 1
)

echo Coletando (pode levar 1-2 minutos)...
adb shell sh /data/local/tmp/mxq_diag.sh > relatorio_mxq.txt 2>&1
adb shell rm /data/local/tmp/mxq_diag.sh

echo.
echo Pronto. Relatorio salvo em: %cd%\relatorio_mxq.txt
endlocal
