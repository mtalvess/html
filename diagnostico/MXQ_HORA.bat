@echo off
REM ==========================================================================
REM MXQ OS - Hora certa e automatica na TV Box
REM - Liga a hora automatica pela internet (servidor oficial NTP.br)
REM - Define o fuso sem horario de verao: o sistema da TV Box e antigo e ainda
REM   aplica o horario de verao extinto em 2019 no fuso "Sao Paulo/Brasilia".
REM - Confere a hora da TV Box com a do notebook
REM - [2] Desfazer volta as configuracoes anteriores
REM ==========================================================================
setlocal
cd /d "%~dp0"
title MXQ OS - Hora certa
set "RAW=https://raw.githubusercontent.com/mtalvess/html/ccr-33af1329-ujb634/diagnostico"
set "NTP=pool.ntp.br"

echo ================================================================
echo   MXQ OS - Hora certa e automatica
echo ================================================================
echo  Na TV Box, ligue "Internet Adb" nas Opcoes de programador.
echo.
echo  [1] Acertar a hora - horario de Brasilia, sem horario de verao
echo      Vale para quase todo o Brasil: SP, RJ, MG, ES, Sul, Nordeste,
echo      GO, DF, PA, AP, TO
echo  [2] Acertar a hora - horario do Amazonas, MT, MS, RO, RR: 1 hora a menos
echo  [3] Acertar a hora - horario do Acre: 2 horas a menos
echo  [4] Desfazer - voltar como estava antes
echo ================================================================
choice /c 1234 /n /m "Escolha 1, 2, 3 ou 4: "
set "OP=%errorlevel%"
if "%OP%"=="1" set "TZ=America/Recife"
if "%OP%"=="2" set "TZ=America/Manaus"
if "%OP%"=="3" set "TZ=America/Rio_Branco"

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
if not exist estado_salvo mkdir estado_salvo
if "%OP%"=="4" goto desfazer

REM ================== ACERTAR ==================
REM Salva o estado anterior uma unica vez
if not exist "estado_salvo\hora.txt" (
  call :ler global auto_time A1
  call :ler global auto_time_zone A2
  call :ler global ntp_server A3
  call :lerprop persist.sys.timezone A4
  call :gravar_estado
)

echo.
echo [1/4] Ligando a hora automatica pela internet - servidor %NTP%...
%ADBEXE% -s %DEV% shell settings put global ntp_server %NTP%
%ADBEXE% -s %DEV% shell settings put global auto_time_zone 0

echo [2/4] Definindo o fuso %TZ%...
%ADBEXE% -s %DEV% shell service call alarm 3 s16 %TZ% >nul 2>nul
set "NOWTZ="
for /f "usebackq delims=" %%z in (`%ADBEXE% -s %DEV% shell getprop persist.sys.timezone`) do set "NOWTZ=%%z"
if /i "%NOWTZ%"=="%TZ%" (
  echo  Fuso definido: %TZ%
) else (
  call :fuso_manual
)

echo [3/4] Pedindo para a TV Box buscar a hora certa agora...
%ADBEXE% -s %DEV% shell settings put global auto_time 0
timeout /t 2 /nobreak >nul
%ADBEXE% -s %DEV% shell settings put global auto_time 1
echo  Aguardando 20 segundos...
timeout /t 20 /nobreak >nul

echo [4/4] Conferindo com o relogio do notebook...
call :conferir
echo.
echo ================================================================
if defined HORA_OK (
  echo  HORA CERTA! A partir de agora a TV Box acerta a hora sozinha
  echo  toda vez que estiver conectada na internet.
) else (
  echo  A hora ainda nao bateu. Reinicie a TV Box, espere 1 minuto
  echo  e abra este programa de novo. Se continuar, envie uma foto
  echo  desta janela para o Claude.
)
echo.
echo  Depois teste a Netflix e a Globoplay.
echo  Desligue "Internet Adb" na TV Box quando terminar.
echo ================================================================
pause
exit /b 0

REM ================== DESFAZER ==================
:desfazer
if not exist "estado_salvo\hora.txt" (
  echo Nenhum estado salvo. Nada a desfazer.
  pause & exit /b 0
)
for /f "usebackq tokens=1,2" %%a in ("estado_salvo\hora.txt") do call :restaurar %%a %%b
del "estado_salvo\hora.txt" >nul 2>nul
echo Configuracoes de hora restauradas.
pause
exit /b 0

REM ================== FUNCOES ==================
:tentar
%ADBEXE% connect %1:5555 2>nul | findstr /i /c:"connected to" >nul && set "IP=%1"
exit /b 0

:ler
set "%3=vazio"
for /f "usebackq delims=" %%v in (`%ADBEXE% -s %DEV% shell settings get %1 %2`) do set "%3=%%v"
exit /b 0

:lerprop
set "%2=vazio"
for /f "usebackq delims=" %%v in (`%ADBEXE% -s %DEV% shell getprop %1`) do set "%2=%%v"
exit /b 0

:gravar_estado
> "estado_salvo\hora.txt" echo auto_time %A1%
>> "estado_salvo\hora.txt" echo auto_time_zone %A2%
>> "estado_salvo\hora.txt" echo ntp_server %A3%
>> "estado_salvo\hora.txt" echo timezone %A4%
exit /b 0

:restaurar
if /i "%1"=="timezone" (
  if /i not "%2"=="vazio" %ADBEXE% -s %DEV% shell service call alarm 3 s16 %2 >nul 2>nul
  exit /b 0
)
if /i "%2"=="vazio" (
  %ADBEXE% -s %DEV% shell settings delete global %1 >nul 2>nul
) else if /i "%2"=="null" (
  %ADBEXE% -s %DEV% shell settings delete global %1 >nul 2>nul
) else (
  %ADBEXE% -s %DEV% shell settings put global %1 %2
)
exit /b 0

:fuso_manual
echo.
echo  A TV Box nao deixou trocar o fuso sozinha. Faca pelo controle:
echo  a tela de Data e hora vai abrir na TV agora.
%ADBEXE% -s %DEV% shell am start -a android.settings.DATE_SETTINGS >nul 2>nul
echo   1. Troque a TV para a TV Box.
echo   2. Desligue "Fuso horario automatico", se existir.
echo   3. Em "Selecionar fuso horario" escolha "Recife".
echo      Se nao existir Recife, escolha "Buenos Aires": mesma hora de
echo      Brasilia e sem horario de verao. Evite "Brasilia" e "Sao Paulo".
echo      Amazonas e vizinhos: "Manaus". Acre: "Rio Branco".
echo   4. Volte aqui e aperte uma tecla.
pause >nul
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
