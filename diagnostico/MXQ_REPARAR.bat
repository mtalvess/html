@echo off
REM ==========================================================================
REM MXQ OS - Reparar Netflix / Globoplay
REM - Limpa os dados do app (correcao oficial indicada pela Netflix para o
REM   erro -121). Apaga o login do app: sera preciso entrar de novo.
REM - Confere a hora da TV Box
REM - Grava o erro do app na hora em que acontece, para analise
REM ==========================================================================
setlocal
cd /d "%~dp0"
title MXQ OS - Reparar apps
set "RAW=https://raw.githubusercontent.com/mtalvess/html/ccr-33af1329-ujb634/diagnostico"

echo ================================================================
echo   MXQ OS - Reparar Netflix e Globoplay
echo ================================================================
echo  Na TV Box, ligue "Internet Adb" nas Opcoes de programador.
echo.
echo  [1] Reparar a Netflix
echo  [2] Reparar a Globoplay
echo  [3] Reparar as duas
echo  [4] So gravar o erro, sem limpar nada
echo ================================================================
choice /c 1234 /n /m "Escolha 1, 2, 3 ou 4: "
set "OP=%errorlevel%"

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
set "OUT=%cd%\resultado_reparo"
if not exist "%OUT%" mkdir "%OUT%"

echo.
echo Conferindo a hora da TV Box...
call :conferir
if not defined HORA_OK (
  echo  ATENCAO: a hora da TV Box esta errada. Rode o MXQ_Hora.exe antes.
)

if "%OP%"=="4" goto capturas
echo.
echo ================================================================
echo  Limpar os dados APAGA O LOGIN do app. Depois sera preciso entrar
echo  de novo com o e-mail e a senha da conta.
echo ================================================================
choice /c SN /m "Continuar"
if errorlevel 2 goto capturas
if "%OP%"=="1" call :limpar com.netflix.mediaclient Netflix
if "%OP%"=="2" call :limpar com.globo.globotv Globoplay
if "%OP%"=="3" call :limpar com.netflix.mediaclient Netflix
if "%OP%"=="3" call :limpar com.globo.globotv Globoplay

:capturas
if not "%OP%"=="2" call :capturar Netflix netflix com.netflix.mediaclient
if not "%OP%"=="1" call :capturar Globoplay globoplay com.globo.globotv

>> "%OUT%\sistema.txt" echo ===== HORA =====
>> "%OUT%\sistema.txt" echo TV: %TVHORA% - diferenca para o notebook: %DIF% s
%ADBEXE% -s %DEV% shell getprop persist.sys.timezone >> "%OUT%\sistema.txt" 2>&1
%ADBEXE% -s %DEV% shell settings get global auto_time >> "%OUT%\sistema.txt" 2>&1
>> "%OUT%\sistema.txt" echo ===== MEMORIA =====
%ADBEXE% -s %DEV% shell cat /proc/meminfo >> "%OUT%\sistema.txt" 2>&1
%ADBEXE% -s %DEV% shell dumpsys meminfo >> "%OUT%\sistema.txt" 2>&1
>> "%OUT%\sistema.txt" echo ===== VERSOES =====
%ADBEXE% -s %DEV% shell dumpsys package com.netflix.mediaclient | findstr /i "versionName" >> "%OUT%\sistema.txt" 2>&1
%ADBEXE% -s %DEV% shell dumpsys package com.globo.globotv | findstr /i "versionName" >> "%OUT%\sistema.txt" 2>&1

echo.
echo ================================================================
echo  PRONTO! Envie para o Claude os arquivos da pasta que vai abrir.
echo  Desligue "Internet Adb" na TV Box quando terminar.
echo ================================================================
explorer "%OUT%"
pause
exit /b 0

REM ================== FUNCOES ==================
:limpar
%ADBEXE% -s %DEV% shell am force-stop %1
%ADBEXE% -s %DEV% shell pm clear %1 > limpar_log.txt 2>&1
findstr /i "Success" limpar_log.txt >nul
if errorlevel 1 (
  echo  - %2: o sistema nao deixou limpar os dados.
) else (
  echo  - %2: dados limpos. Sera preciso entrar na conta de novo.
)
exit /b 0

:capturar
echo.
echo ================================================================
echo  Teste da %1
%ADBEXE% -s %DEV% logcat -c
%ADBEXE% -s %DEV% logcat -b crash -c >nul 2>nul
echo  Troque a TV para a TV Box, abra a %1 pelo MXQ OS, entre na conta
echo  se pedir, e tente assistir algo ate o problema acontecer.
echo  Depois volte aqui e aperte qualquer tecla.
echo ================================================================
pause >nul
%ADBEXE% -s %DEV% logcat -d -v time > "%OUT%\log_%2.txt" 2>&1
>> "%OUT%\log_%2.txt" echo ===== CRASHES =====
%ADBEXE% -s %DEV% logcat -b crash -d -v time >> "%OUT%\log_%2.txt" 2>&1
>> "%OUT%\log_%2.txt" echo ===== MEMORIA DO APP =====
%ADBEXE% -s %DEV% shell dumpsys meminfo %3 >> "%OUT%\log_%2.txt" 2>&1
echo  Teste da %1 salvo.
exit /b 0

:tentar
%ADBEXE% connect %1:5555 2>nul | findstr /i /c:"connected to" >nul && set "IP=%1"
exit /b 0

:conferir
set "HORA_OK="
set "TVS="
set "PCS="
for /f "usebackq delims=" %%t in (`%ADBEXE% -s %DEV% shell date +%%s`) do set "TVS=%%t"
for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "[DateTimeOffset]::UtcNow.ToUnixTimeSeconds()"`) do set "PCS=%%p"
set /a DIF=PCS-TVS
if %DIF% LSS 0 set /a DIF=-DIF
for /f "usebackq delims=" %%q in (`%ADBEXE% -s %DEV% shell date '+%%d/%%m/%%Y %%H:%%M'`) do set "TVHORA=%%q"
echo  Hora mostrada pela TV Box: %TVHORA%
echo  Diferenca para o relogio do notebook: %DIF% segundos
if %DIF% LEQ 90 set "HORA_OK=1"
exit /b 0
