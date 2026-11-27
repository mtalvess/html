@echo off
REM ==========================================================================
REM MXQ OS - FASE 1 - Diagnostico automatico (tudo em um)
REM De dois cliques. Ele baixa o adb oficial do Google, ACHA SOZINHO a TV Box
REM na rede, espera a autorizacao na TV, le o hardware e captura os erros.
REM SOMENTE LEITURA: nao altera, nao instala e nao remove nada na TV Box.
REM ==========================================================================
setlocal
cd /d "%~dp0"
title MXQ OS - Diagnostico automatico
set "RAW=https://raw.githubusercontent.com/mtalvess/html/ccr-33af1329-ujb634/diagnostico"

echo ================================================================
echo   MXQ OS - Diagnostico automatico da TV Box
echo ================================================================
echo  So precisa fazer isto UMA VEZ na TV Box, com o controle:
echo   1. Configuracoes ^> Sobre ^> clique 7 vezes em "Numero da versao"
echo   2. Volte ^> Opcoes do desenvolvedor ^> ative "Depuracao USB"
echo      e, se existir, "ADB por rede" ou "Depuracao por rede"
echo.
echo  Deixe a TV Box ligada e o notebook no Wi-Fi de casa.
echo ================================================================
echo  Aperte qualquer tecla quando estiver pronto.
pause >nul

REM ---------- 1. adb ----------
set "ADBEXE="
if exist "adb.exe" set "ADBEXE=adb.exe"
if exist "platform-tools\adb.exe" set "ADBEXE=platform-tools\adb.exe"
if not defined ADBEXE (
  echo.
  echo [1/6] Baixando a ferramenta oficial do Google...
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
  echo [ERRO] Nao foi possivel preparar a ferramenta.
  pause & exit /b 1
)
echo [1/6] Ferramenta pronta.

REM ---------- 2. scripts ----------
echo [2/6] Baixando o diagnostico...
if not exist mxq_diag.sh curl -L -s -o mxq_diag.sh %RAW%/mxq_diag.sh
if not exist mxq_achar_ip.ps1 curl -L -s -o mxq_achar_ip.ps1 %RAW%/mxq_achar_ip.ps1
if not exist mxq_diag.sh (
  echo [ERRO] Falha no download. Verifique a internet do notebook.
  pause & exit /b 1
)
set "OUT=%cd%\resultado_mxq"
if not exist "%OUT%" mkdir "%OUT%"

REM ---------- 3. achar a TV Box na rede ----------
:procurar
echo.
echo [3/6] Procurando a TV Box na sua rede (ate 1 minuto)...
"%ADBEXE%" start-server >nul 2>nul
set "IP="
for /f "usebackq delims=" %%a in (`powershell -NoProfile -ExecutionPolicy Bypass -File mxq_achar_ip.ps1`) do (
  if not defined IP call :tentar %%a
)
if not defined IP (
  echo.
  echo  Nao encontrei a TV Box automaticamente.
  echo  Confira se a Depuracao esta ativada na TV Box e se ela esta ligada.
  echo.
  echo  [1] Procurar de novo
  echo  [2] Digitar o IP manualmente - veja em Configuracoes ^> Rede na TV Box
  choice /c 12 /n /m "Escolha 1 ou 2: "
  if errorlevel 2 goto manual
  goto procurar
)
goto autorizar

:manual
set "IPM="
set /p IPM=Digite o IP da TV Box (ex: 192.168.0.50) e aperte Enter: 
if "%IPM%"=="" goto manual
set "IP="
call :tentar %IPM%
if defined IP goto autorizar
echo.
echo  A TV Box RECUSOU a conexao pela rede.
echo  Na TV Box, em Opcoes do desenvolvedor, ative "ADB por rede",
echo  "Depuracao por rede" ou "Depuracao sem fio". So "Depuracao USB" nao basta.
echo  Depois volte aqui e aperte qualquer tecla para tentar de novo.
pause >nul
set "IP="
call :tentar %IPM%
if defined IP goto autorizar
goto procurar

REM ---------- espera a autorizacao na TV ----------
:autorizar
echo.
echo  TV Box encontrada: %IP%
echo  Se a TV estiver mostrando o notebook, troque a entrada da TV
echo  - botao INPUT ou Fonte - para o HDMI da TV Box para ver o aviso.
echo  *** OLHE A TV: se aparecer "Permitir depuracao?", marque
echo      "Sempre permitir" e aperte OK no controle. ***
set /a T=0
:esperar
"%ADBEXE%" -s %IP%:5555 get-state >nul 2>nul && goto conectado
set /a T+=1
if %T% GEQ 60 (
  echo [ERRO] A TV nao autorizou a conexao em 2 minutos.
  choice /m "Tentar de novo"
  if errorlevel 2 exit /b 1
  goto procurar
)
timeout /t 2 /nobreak >nul
"%ADBEXE%" connect %IP%:5555 >nul 2>nul
goto esperar

:conectado
echo  Conectado!

REM ---------- 4. leitura ----------
echo.
echo [4/6] Lendo o hardware (1 a 2 minutos). Aguarde...
"%ADBEXE%" -s %IP%:5555 push mxq_diag.sh /data/local/tmp/mxq_diag.sh >nul
"%ADBEXE%" -s %IP%:5555 shell sh /data/local/tmp/mxq_diag.sh > "%OUT%\relatorio_mxq.txt" 2>&1
"%ADBEXE%" -s %IP%:5555 shell rm /data/local/tmp/mxq_diag.sh
echo  Leitura concluida.

REM ---------- 5 e 6. erros ----------
call :capturar Netflix netflix 5
call :capturar Globoplay globoplay 6

echo.
echo ================================================================
echo  CONCLUIDO! A pasta com os resultados vai abrir agora.
echo  Envie os 3 arquivos dela na conversa com o Claude.
echo ================================================================
explorer "%OUT%"
pause
endlocal
exit /b 0

REM ---------- funcoes ----------
:tentar
"%ADBEXE%" connect %1:5555 2>nul | findstr /i /c:"connected to" >nul && set "IP=%1"
exit /b 0

:capturar
echo.
echo [%3/6] Teste da %1
"%ADBEXE%" -s %IP%:5555 logcat -c
"%ADBEXE%" -s %IP%:5555 logcat -b crash -c >nul 2>nul
echo  *** AGORA, na TV: abra a %1 e tente assistir algo ate o problema
echo      acontecer (tela preta, fechar sozinho ou travar). ***
echo  Depois volte aqui e aperte qualquer tecla.
pause >nul
"%ADBEXE%" -s %IP%:5555 logcat -d -v time > "%OUT%\log_%2.txt" 2>&1
echo.>> "%OUT%\log_%2.txt"
echo ===== CRASHES =====>> "%OUT%\log_%2.txt"
"%ADBEXE%" -s %IP%:5555 logcat -b crash -d -v time >> "%OUT%\log_%2.txt" 2>&1
echo ===== MEMORIA =====>> "%OUT%\log_%2.txt"
"%ADBEXE%" -s %IP%:5555 shell cat /proc/meminfo >> "%OUT%\log_%2.txt" 2>&1
"%ADBEXE%" -s %IP%:5555 shell dumpsys meminfo >> "%OUT%\log_%2.txt" 2>&1
echo  Teste da %1 salvo.
exit /b 0
