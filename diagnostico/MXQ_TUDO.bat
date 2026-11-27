@echo off
REM ==========================================================================
REM MXQ OS - TUDO EM UM CLIQUE
REM Hora certa + modo extra leve + MXQ OS como tela inicial + reinicio + medicao.
REM Sem root. Tudo reversivel: MXQ_Otimizar [2] e MXQ_Hora [4] desfazem.
REM O Wi-Fi fica LIGADO (necessario para espelhar o celular).
REM ==========================================================================
setlocal
cd /d "%~dp0"
title MXQ OS - Tudo em um clique
set "RAW=https://raw.githubusercontent.com/mtalvess/html/ccr-33af1329-ujb634/diagnostico"
set "APK_URL=https://github.com/mtalvess/html/releases/download/mxq-os-teste/MXQ_OS.apk"
set "NTP=pool.ntp.br"
set "TZ=America/Recife"
set "APPS=com.google.android.youtube.tv com.netflix.mediaclient com.globo.globotv acr.browser.barebones com.android.chrome com.mxqos.launcher"
set "ANIMS=window_animation_scale transition_animation_scale animator_duration_scale"
set "PKGS=com.cghs.stresstest com.mm.droid.livetv.tve com.simple.appstore.flymarket com.google.android.marvin.talkback com.rockchips.mediacenter com.rockchip.devicetest com.DeviceTest com.example.txczdevicetest com.adups.fota com.google.android.katniss com.android.vending"

echo ================================================================
echo   MXQ OS - TUDO EM UM CLIQUE
echo ================================================================
echo  Antes, na TV Box: Opcoes de programador ^> "Internet Adb" LIGADA.
echo.
echo  Este programa vai, sozinho:
echo   1. Acertar a hora - horario de Brasilia, sem horario de verao
echo   2. Deixar a TV Box no modo mais leve possivel
echo      inclusive desligando a Play Store - religue pelo MXQ_Otimizar [2]
echo   3. Instalar ou atualizar o MXQ OS e usar como tela inicial
echo   4. Pre-compilar YouTube, Netflix, Globoplay e navegadores para
echo      ABRIREM MAIS RAPIDO - recurso oficial do Android
echo   5. Reiniciar a TV Box e medir quanto tempo cada app leva para abrir
echo      A TV Box vai abrir os apps sozinha nessa hora.
echo.
echo  Leva de 10 a 20 minutos. Nao mexa no controle durante o processo.
echo ================================================================
choice /c SN /m "Comecar"
if errorlevel 2 exit /b 0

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
if exist compilar_log.txt del compilar_log.txt
set "OUT=%cd%\resultado_tudo"
if not exist "%OUT%" mkdir "%OUT%"

REM ---------- 1. HORA ----------
echo.
echo [1/5] Acertando a hora...
if not exist "estado_salvo\hora.txt" (
  call :ler global auto_time A1
  call :ler global auto_time_zone A2
  call :ler global ntp_server A3
  call :lerprop persist.sys.timezone A4
  call :gravar_estado
)
%ADBEXE% -s %DEV% shell settings put global ntp_server %NTP%
%ADBEXE% -s %DEV% shell settings put global auto_time_zone 0
%ADBEXE% -s %DEV% shell service call alarm 3 s16 %TZ% >nul 2>nul
%ADBEXE% -s %DEV% shell settings put global auto_time 0
%ADBEXE% -s %DEV% shell settings put global auto_time 1
set "NOWTZ="
for /f "usebackq delims=" %%z in (`%ADBEXE% -s %DEV% shell getprop persist.sys.timezone`) do set "NOWTZ=%%z"
echo  Fuso: %NOWTZ%

REM ---------- 2. MODO EXTRA LEVE ----------
echo.
echo [2/5] Deixando a TV Box mais leve...
if not exist "estado_salvo\animacoes.txt" (
  for %%n in (%ANIMS%) do call :salvar_anim %%n
)
if not exist "estado_salvo\localizacao.txt" call :salvar_valor secure location_providers_allowed localizacao.txt
for %%k in (%PKGS%) do call :desativar %%k
for %%n in (%ANIMS%) do %ADBEXE% -s %DEV% shell settings put global %%n 0
echo  - animacoes desligadas
%ADBEXE% -s %DEV% shell settings put secure location_providers_allowed -gps
%ADBEXE% -s %DEV% shell settings put secure location_providers_allowed -network
echo  - localizacao desligada
%ADBEXE% -s %DEV% shell pm trim-caches 64G >nul 2>nul && echo  - cache dos apps limpo

REM ---------- 3. MXQ OS ----------
echo.
echo [3/5] Instalando o MXQ OS...
if exist MXQ_OS.apk del MXQ_OS.apk
curl -L -s -f -o MXQ_OS.apk %APK_URL%
if not exist MXQ_OS.apk (
  echo  [AVISO] Nao consegui baixar o MXQ OS. O resto foi aplicado.
  goto compilar
)
%ADBEXE% -s %DEV% install -r MXQ_OS.apk > instalar_log.txt 2>&1
findstr /i "Success" instalar_log.txt >nul
if errorlevel 1 (
  echo  [AVISO] A instalacao do MXQ OS falhou:
  type instalar_log.txt
  goto compilar
)
echo  - MXQ OS instalado
%ADBEXE% -s %DEV% shell cmd package set-home-activity com.mxqos.launcher/.HomeActivity > home_log.txt 2>&1
findstr /i "Success" home_log.txt >nul
if errorlevel 1 (
  set "HOME_MANUAL=1"
  echo  - escolha o MXQ OS no botao INICIO depois que a TV Box reiniciar
) else (
  echo  - MXQ OS definido como tela inicial
)

REM ---------- 4. PRE-COMPILAR OS APPS ----------
:compilar
echo.
echo [4/5] Pre-compilando os apps para abrirem mais rapido.
echo       Pode levar varios minutos por app. Aguarde...
for %%a in (%APPS%) do call :compilar_app %%a

REM ---------- 5. REINICIAR E MEDIR ----------
:reiniciar
echo.
echo [5/5] Reiniciando a TV Box - aguarde ate 3 minutos...
%ADBEXE% -s %DEV% reboot
timeout /t 45 /nobreak >nul
set /a T=0
set "BOOT="
:esperar_boot
%ADBEXE% connect %DEV% >nul 2>nul
for /f "usebackq delims=" %%b in (`%ADBEXE% -s %DEV% shell getprop sys.boot_completed 2^>nul`) do set "BOOT=%%b"
if "%BOOT%"=="1" goto ligada
set /a T+=1
if %T% GEQ 30 goto sem_medicao
timeout /t 5 /nobreak >nul
goto esperar_boot

:ligada
echo  TV Box ligada. Esperando 60 segundos para estabilizar...
timeout /t 60 /nobreak >nul
call :conferir
> "%OUT%\relatorio_tudo.txt" echo ===== HORA =====
>> "%OUT%\relatorio_tudo.txt" echo TV: %TVHORA% - diferenca para o notebook: %DIF% s
%ADBEXE% -s %DEV% shell getprop persist.sys.timezone >> "%OUT%\relatorio_tudo.txt" 2>&1
>> "%OUT%\relatorio_tudo.txt" echo ===== TELA INICIAL =====
%ADBEXE% -s %DEV% shell cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.HOME >> "%OUT%\relatorio_tudo.txt" 2>&1
>> "%OUT%\relatorio_tudo.txt" echo ===== APPS DESATIVADOS =====
%ADBEXE% -s %DEV% shell pm list packages -d >> "%OUT%\relatorio_tudo.txt" 2>&1
>> "%OUT%\relatorio_tudo.txt" echo ===== TEMPO DE ABERTURA DOS APPS - TotalTime em ms =====
echo  Medindo o tempo de abertura - a TV Box vai abrir os apps sozinha...
call :medir_app YouTube com.google.android.youtube.tv/com.google.android.apps.youtube.tv.cobalt.activity.ShellActivity
call :medir_app Netflix com.netflix.mediaclient/.ui.launch.UIWebViewActivity
call :medir_app Globoplay com.globo.globotv/.splashmobile.SplashActivity
call :medir_app Lightning acr.browser.barebones/acr.browser.lightning.activity.MainActivity
%ADBEXE% -s %DEV% shell input keyevent 3
>> "%OUT%\relatorio_tudo.txt" echo ===== COMPILACAO =====
type compilar_log.txt >> "%OUT%\relatorio_tudo.txt" 2>nul
>> "%OUT%\relatorio_tudo.txt" echo ===== MEMORIA =====
%ADBEXE% -s %DEV% shell dumpsys meminfo >> "%OUT%\relatorio_tudo.txt" 2>&1
>> "%OUT%\relatorio_tudo.txt" echo ===== CARGA =====
%ADBEXE% -s %DEV% shell cat /proc/loadavg >> "%OUT%\relatorio_tudo.txt" 2>&1
echo.
echo ================================================================
echo  PRONTO! A TV Box esta no modo mais leve, com o MXQ OS.
if defined HORA_OK echo  Hora: CERTA.
if not defined HORA_OK echo  Hora: ainda diferente do notebook - rode o MXQ_Hora.exe.
if defined HOME_MANUAL echo  Aperte INICIO no controle, escolha MXQ OS e depois "Sempre".
echo.
echo  Envie para o Claude o arquivo relatorio_tudo.txt da pasta que vai abrir.
echo  Desligue "Internet Adb" na TV Box quando terminar.
echo  Para instalar apps, religue a Play Store: MXQ_Otimizar.exe, opcao [2].
echo ================================================================
explorer "%OUT%"
pause
exit /b 0

:sem_medicao
echo.
echo  As mudancas foram aplicadas, mas a TV Box nao respondeu apos reiniciar
echo  para a medicao. Isso nao e um problema: use a TV normalmente.
pause
exit /b 0

REM ================== FUNCOES ==================
:compilar_app
%ADBEXE% -s %DEV% shell pm list packages %1 | findstr /x /c:"package:%1" >nul
if errorlevel 1 exit /b 0
echo  - %1 ...
>> compilar_log.txt echo %1:
REM App fechado antes de compilar; se o modo completo falhar (app grande, pouca memoria),
REM tenta modos mais leves. Todos sao modos oficiais do Android 7 e o [2] do Otimizar desfaz.
%ADBEXE% -s %DEV% shell am force-stop %1 >nul 2>nul
for %%m in (speed speed-profile space) do (
  %ADBEXE% -s %DEV% shell cmd package compile -m %%m -f %1 > compilar_um.txt 2>&1
  >> compilar_log.txt echo   modo %%m:
  type compilar_um.txt >> compilar_log.txt
  findstr /i "Success" compilar_um.txt >nul && exit /b 0
)
>> compilar_log.txt echo   motivo da falha - dex2oat:
%ADBEXE% -s %DEV% logcat -d -v time -s dex2oat:* installd:* PackageManager.DexOptimizer:* | findstr /v "^-" >> compilar_log.txt 2>&1
exit /b 0

:medir_app
>> "%OUT%\relatorio_tudo.txt" echo --- %1
%ADBEXE% -s %DEV% shell am start -W -n %2 | findstr /i "Status TotalTime WaitTime" >> "%OUT%\relatorio_tudo.txt" 2>&1
timeout /t 8 /nobreak >nul
%ADBEXE% -s %DEV% shell input keyevent 3
timeout /t 4 /nobreak >nul
exit /b 0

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
:salvar_valor
set "V="
for /f "usebackq delims=" %%v in (`%ADBEXE% -s %DEV% shell settings get %1 %2`) do set "V=%%v"
if "%V%"=="" set "V=vazio"
if /i "%V%"=="null" set "V=vazio"
> "estado_salvo\%3" echo %V%
exit /b 0

:salvar_anim
set "V="
for /f "usebackq delims=" %%v in (`%ADBEXE% -s %DEV% shell settings get global %1`) do set "V=%%v"
if "%V%"=="" set "V=null"
>> "estado_salvo\animacoes.txt" echo %1 %V%
exit /b 0

:desativar
%ADBEXE% -s %DEV% shell pm list packages %1 | findstr /x /c:"package:%1" >nul
if errorlevel 1 (
  echo  - %1: nao instalado, ignorado
  exit /b 0
)
%ADBEXE% -s %DEV% shell pm disable-user --user 0 %1 | findstr /i "disabled" >nul
if errorlevel 1 (
  echo  - %1: o sistema nao permitiu desativar, ignorado
  exit /b 0
)
findstr /x /c:"%1" "estado_salvo\desativados.txt" >nul 2>nul || >> "estado_salvo\desativados.txt" echo %1
echo  - %1: desativado
exit /b 0

