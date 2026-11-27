@echo off
REM ==========================================================================
REM MXQ OS - FASE 1 - Diagnostico automatico (tudo em um)
REM Coloque este arquivo na mesma pasta do adb.exe (ex: C:\mxq) e de 2 cliques.
REM SOMENTE LEITURA: nao altera, nao instala e nao remove nada na TV Box.
REM ==========================================================================
setlocal
cd /d "%~dp0"
title MXQ OS - Diagnostico automatico

if not exist adb.exe (
  echo [ERRO] adb.exe nao esta nesta pasta: %cd%
  echo Baixe o SDK Platform-Tools e coloque este arquivo junto do adb.exe.
  pause & exit /b 1
)

set OUT=%cd%\resultado_mxq
if not exist "%OUT%" mkdir "%OUT%"

echo.
echo [1/5] Baixando o script de diagnostico...
curl -s -o mxq_diag.sh https://raw.githubusercontent.com/mtalvess/html/ccr-33af1329-ujb634/diagnostico/mxq_diag.sh
if not exist mxq_diag.sh (
  echo [ERRO] Falha no download. Verifique a internet do notebook.
  pause & exit /b 1
)

echo.
set /p IP=[2/5] Digite o IP da TV Box (ex: 192.168.0.50) e aperte Enter:
adb disconnect >nul 2>nul
adb connect %IP%:5555
echo.
echo  Se apareceu "Permitir depuracao?" na TV: marque "Sempre permitir" e confirme.
echo  Depois volte aqui.
pause
adb connect %IP%:5555 >nul 2>nul
adb -s %IP%:5555 get-state >nul 2>nul
if errorlevel 1 (
  echo [ERRO] Nao foi possivel conectar na TV Box.
  echo  - Confira o IP e se a Depuracao esta ativada nas Opcoes do desenvolvedor.
  echo  - Confira se notebook e TV Box estao no mesmo roteador.
  adb devices
  pause & exit /b 1
)
set ADB=adb -s %IP%:5555
echo Conectado.

echo.
echo [3/5] Lendo o hardware (1 a 2 minutos)...
%ADB% push mxq_diag.sh /data/local/tmp/mxq_diag.sh >nul
%ADB% shell sh /data/local/tmp/mxq_diag.sh > "%OUT%\relatorio_mxq.txt" 2>&1
%ADB% shell rm /data/local/tmp/mxq_diag.sh
echo Relatorio salvo.

call :capturar netflix 4
call :capturar globoplay 5

echo.
echo ================================================================
echo  CONCLUIDO. Arquivos em: %OUT%
echo   - relatorio_mxq.txt
echo   - log_netflix.txt
echo   - log_globoplay.txt
echo  Envie esses 3 arquivos na conversa com o Claude.
echo  (Revise antes: podem conter o nome da sua rede Wi-Fi.)
echo ================================================================
explorer "%OUT%"
pause
endlocal
exit /b 0

:capturar
echo.
echo [%2/5] Captura de erro: %1
%ADB% logcat -c
%ADB% logcat -b crash -c >nul 2>nul
echo  AGORA, na TV: abra o %1 e tente assistir ate o problema acontecer
echo  (tela preta, fechar sozinho ou travar). Depois volte aqui.
pause
%ADB% logcat -d -v time > "%OUT%\log_%1.txt" 2>&1
echo.>> "%OUT%\log_%1.txt"
echo ===== CRASHES =====>> "%OUT%\log_%1.txt"
%ADB% logcat -b crash -d -v time >> "%OUT%\log_%1.txt" 2>&1
echo ===== MEMORIA =====>> "%OUT%\log_%1.txt"
%ADB% shell cat /proc/meminfo >> "%OUT%\log_%1.txt" 2>&1
%ADB% shell dumpsys meminfo >> "%OUT%\log_%1.txt" 2>&1
echo Log de %1 salvo.
exit /b 0
