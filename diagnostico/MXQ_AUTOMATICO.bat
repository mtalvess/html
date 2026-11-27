@echo off
REM ==========================================================================
REM MXQ OS - FASE 1 - Diagnostico automatico (tudo em um)
REM Salve este arquivo em qualquer pasta (ex: mxq na Area de Trabalho) e de
REM dois cliques. Ele baixa sozinho o adb oficial do Google, conecta na TV Box,
REM le o hardware e captura os erros da Netflix e da Globoplay.
REM SOMENTE LEITURA: nao altera, nao instala e nao remove nada na TV Box.
REM ==========================================================================
setlocal
cd /d "%~dp0"
title MXQ OS - Diagnostico automatico

echo ================================================================
echo   MXQ OS - Diagnostico automatico da TV Box
echo ================================================================
echo  Antes de continuar, na TV Box:
echo   1. Configuracoes ^> Sobre ^> clique 7 vezes em "Numero da versao"
echo   2. Opcoes do desenvolvedor ^> ative "Depuracao USB" e, se houver,
echo      "ADB por rede" / "Depuracao por rede"
echo   3. Anote o IP da TV Box (Configuracoes ^> Rede)
echo  O notebook precisa estar no mesmo roteador da TV Box.
echo ================================================================
pause

REM ---------- 1. adb: usa o que existir ou baixa o oficial do Google ----------
set "ADBEXE="
if exist "adb.exe" set "ADBEXE=adb.exe"
if exist "platform-tools\adb.exe" set "ADBEXE=platform-tools\adb.exe"
if not defined ADBEXE (
  echo.
  echo [1/6] Baixando o SDK Platform-Tools oficial do Google...
  curl -L -s -o platform-tools.zip https://dl.google.com/android/repository/platform-tools-latest-windows.zip
  if not exist platform-tools.zip (
    echo [ERRO] Falha no download. Verifique a internet do notebook.
    pause & exit /b 1
  )
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Expand-Archive -Force -LiteralPath 'platform-tools.zip' -DestinationPath '.'"
  del platform-tools.zip
  if exist "platform-tools\adb.exe" set "ADBEXE=platform-tools\adb.exe"
)
if not defined ADBEXE (
  echo [ERRO] Nao foi possivel preparar o adb.
  pause & exit /b 1
)
echo [1/6] adb pronto: %ADBEXE%

REM ---------- 2. script de diagnostico ----------
echo.
echo [2/6] Baixando o script de diagnostico...
curl -L -s -o mxq_diag.sh https://raw.githubusercontent.com/mtalvess/html/ccr-33af1329-ujb634/diagnostico/mxq_diag.sh
if not exist mxq_diag.sh (
  echo [ERRO] Falha no download do script.
  pause & exit /b 1
)

set "OUT=%cd%\resultado_mxq"
if not exist "%OUT%" mkdir "%OUT%"

REM ---------- 3. conexao ----------
:pedir_ip
echo.
set "IP="
set /p IP=[3/6] Digite o IP da TV Box (ex: 192.168.0.50) e aperte Enter:
if "%IP%"=="" goto pedir_ip
"%ADBEXE%" disconnect >nul 2>nul
"%ADBEXE%" connect %IP%:5555
echo.
echo  Se apareceu "Permitir depuracao?" na TV: marque "Sempre permitir"
echo  e confirme com o controle. Depois volte aqui.
pause
"%ADBEXE%" connect %IP%:5555 >nul 2>nul
"%ADBEXE%" -s %IP%:5555 get-state >nul 2>nul
if errorlevel 1 (
  echo.
  echo [ERRO] Nao conectou na TV Box.
  echo  - Confira o IP e se a Depuracao esta ativada.
  echo  - Confira se notebook e TV Box estao no mesmo roteador.
  "%ADBEXE%" devices
  echo.
  choice /m "Tentar de novo"
  if errorlevel 2 exit /b 1
  goto pedir_ip
)
echo Conectado.

REM ---------- 4. leitura do hardware ----------
echo.
echo [4/6] Lendo o hardware (1 a 2 minutos)...
"%ADBEXE%" -s %IP%:5555 push mxq_diag.sh /data/local/tmp/mxq_diag.sh >nul
"%ADBEXE%" -s %IP%:5555 shell sh /data/local/tmp/mxq_diag.sh > "%OUT%\relatorio_mxq.txt" 2>&1
"%ADBEXE%" -s %IP%:5555 shell rm /data/local/tmp/mxq_diag.sh
echo Relatorio salvo.

REM ---------- 5 e 6. captura dos erros ----------
call :capturar netflix 5
call :capturar globoplay 6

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
echo [%2/6] Captura de erro: %1
"%ADBEXE%" -s %IP%:5555 logcat -c
"%ADBEXE%" -s %IP%:5555 logcat -b crash -c >nul 2>nul
echo  AGORA, na TV: abra o %1 e tente assistir ate o problema acontecer
echo  (tela preta, fechar sozinho ou travar). Depois volte aqui.
pause
"%ADBEXE%" -s %IP%:5555 logcat -d -v time > "%OUT%\log_%1.txt" 2>&1
echo.>> "%OUT%\log_%1.txt"
echo ===== CRASHES =====>> "%OUT%\log_%1.txt"
"%ADBEXE%" -s %IP%:5555 logcat -b crash -d -v time >> "%OUT%\log_%1.txt" 2>&1
echo ===== MEMORIA =====>> "%OUT%\log_%1.txt"
"%ADBEXE%" -s %IP%:5555 shell cat /proc/meminfo >> "%OUT%\log_%1.txt" 2>&1
"%ADBEXE%" -s %IP%:5555 shell dumpsys meminfo >> "%OUT%\log_%1.txt" 2>&1
echo Log de %1 salvo.
exit /b 0
