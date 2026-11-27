@echo off
REM ==========================================================================
REM MXQ OS - FASE 2 - Coleta de dados para construir o launcher
REM Nao altera configuracoes. Abre YouTube, Netflix, Globoplay e Chrome para
REM medir o tempo de abertura e volta para a tela inicial.
REM ==========================================================================
setlocal
cd /d "%~dp0"
title MXQ OS - Coleta para o novo sistema
set "RAW=https://raw.githubusercontent.com/mtalvess/html/ccr-33af1329-ujb634/diagnostico"

echo ================================================================
echo   MXQ OS - Coleta de dados para o novo sistema
echo ================================================================
echo  Na TV Box, ligue "Internet Adb" nas Opcoes de programador.
echo  Durante a coleta, a TV Box vai abrir YouTube, Netflix,
echo  Globoplay e Chrome sozinha. Nao mexa no controle nessa hora.
echo ================================================================
echo  Aperte qualquer tecla para comecar.
pause >nul

REM ---------- adb ----------
set "ADBEXE="
if exist "adb.exe" set "ADBEXE=adb.exe"
if exist "platform-tools\adb.exe" set "ADBEXE=platform-tools\adb.exe"
if not defined ADBEXE (
  echo Baixando a ferramenta oficial do Google...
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
if not exist mxq_coleta_fase2.sh curl -L -s -o mxq_coleta_fase2.sh %RAW%/mxq_coleta_fase2.sh
if not exist mxq_achar_ip.ps1 curl -L -s -o mxq_achar_ip.ps1 %RAW%/mxq_achar_ip.ps1

REM ---------- conexao ----------
:procurar
echo.
echo Procurando a TV Box na sua rede...
%ADBEXE% start-server >nul 2>nul
set "IP="
for /f "usebackq delims=" %%a in (`powershell -NoProfile -ExecutionPolicy Bypass -File mxq_achar_ip.ps1`) do (
  if not defined IP call :tentar %%a
)
if defined IP goto conectado
echo.
echo  Nao encontrei a TV Box. Confira se "Internet Adb" esta ligada.
echo  [1] Procurar de novo
echo  [2] Digitar o IP manualmente - veja em Configuracoes ^> Rede
choice /c 12 /n /m "Escolha 1 ou 2: "
if errorlevel 2 goto manual
goto procurar

:manual
set "IPM="
set /p IPM=Digite o IP da TV Box e aperte Enter:
if "%IPM%"=="" goto manual
call :tentar %IPM%
if defined IP goto conectado
echo  A TV Box recusou. Ligue "Internet Adb" e aperte uma tecla.
pause >nul
goto procurar

:conectado
set "DEV=%IP%:5555"
set "PLAT="
for /f "usebackq delims=" %%p in (`%ADBEXE% -s %DEV% shell getprop ro.board.platform`) do set "PLAT=%%p"
echo %PLAT% | findstr /i "rk322x" >nul
if errorlevel 1 (
  echo [PARADO] O aparelho em %IP% nao e a TV Box RK3229 - plataforma: %PLAT%
  pause & exit /b 1
)
echo Conectado na TV Box %PLAT% em %IP%.

set "OUT=%cd%\resultado_fase2"
if not exist "%OUT%" mkdir "%OUT%"

REM ---------- fluidez da tela inicial de fabrica ----------
%ADBEXE% -s %DEV% shell input keyevent 3
%ADBEXE% -s %DEV% shell dumpsys gfxinfo com.droidlogic.mboxlauncher reset >nul 2>nul
echo.
echo ================================================================
echo  Troque a TV para a TV Box. Na TELA INICIAL, navegue com as
echo  setas do controle por uns 20 segundos: esquerda, direita,
echo  cima e baixo. Nao abra nenhum app.
echo  Depois volte aqui e aperte qualquer tecla.
echo ================================================================
pause >nul

REM ---------- coleta ----------
echo.
echo Coletando - leva de 2 a 4 minutos. A TV Box vai abrir os apps sozinha.
%ADBEXE% -s %DEV% push mxq_coleta_fase2.sh /data/local/tmp/mxq_coleta_fase2.sh >nul
%ADBEXE% -s %DEV% shell sh /data/local/tmp/mxq_coleta_fase2.sh > "%OUT%\coleta_fase2.txt" 2>&1
%ADBEXE% -s %DEV% shell rm /data/local/tmp/mxq_coleta_fase2.sh
%ADBEXE% -s %DEV% shell input keyevent 3

echo.
echo ================================================================
echo  PRONTO! Envie para o Claude o arquivo coleta_fase2.txt
echo  da pasta que vai abrir agora.
echo  Depois desligue "Internet Adb" na TV Box.
echo ================================================================
explorer "%OUT%"
pause
exit /b 0

:tentar
%ADBEXE% connect %1:5555 2>nul | findstr /i /c:"connected to" >nul && set "IP=%1"
exit /b 0
