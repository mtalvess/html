@echo off
REM ==========================================================================
REM MXQ OS - Instalar / voltar para a tela de fabrica / medir
REM [1] Baixa o APK de teste do MXQ OS e instala (atualiza por cima)
REM [2] Volta para a tela inicial de fabrica (e opcionalmente remove o MXQ OS)
REM [3] Mede memoria e fluidez do MXQ OS
REM A tela de fabrica NUNCA e removida.
REM ==========================================================================
setlocal
cd /d "%~dp0"
title MXQ OS - Instalador
set "RAW=https://raw.githubusercontent.com/mtalvess/html/ccr-33af1329-ujb634/diagnostico"
set "APK_URL=https://github.com/mtalvess/html/releases/download/mxq-os-teste/MXQ_OS.apk"
set "MXQ_PKG=com.mxqos.launcher"
set "MXQ_HOME=com.mxqos.launcher/.HomeActivity"
set "FAB_HOME=com.droidlogic.mboxlauncher/.Launcher"

echo ================================================================
echo   MXQ OS - Instalador
echo ================================================================
echo  Na TV Box, ligue "Internet Adb" nas Opcoes de programador.
echo.
echo  [1] Instalar ou atualizar o MXQ OS
echo  [2] Voltar para a tela inicial de fabrica
echo  [3] Medir memoria e fluidez do MXQ OS
echo ================================================================
choice /c 123 /n /m "Escolha 1, 2 ou 3: "
set "MODO=%errorlevel%"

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

if "%MODO%"=="2" goto fabrica
if "%MODO%"=="3" goto medir

REM ================== INSTALAR ==================
echo.
echo Baixando o MXQ OS...
if exist MXQ_OS.apk del MXQ_OS.apk
curl -L -s -f -o MXQ_OS.apk %APK_URL%
if not exist MXQ_OS.apk (
  echo [ERRO] Nao foi possivel baixar o MXQ OS. Verifique a internet.
  pause & exit /b 1
)
echo Instalando na TV Box...
%ADBEXE% -s %DEV% install -r MXQ_OS.apk > instalar_log.txt 2>&1
findstr /i "Success" instalar_log.txt >nul
if errorlevel 1 (
  echo [ERRO] A instalacao falhou:
  type instalar_log.txt
  echo.
  echo Se aparecer INSTALL_FAILED_UPDATE_INCOMPATIBLE, a versao instalada tem
  echo outra assinatura. Use a opcao [2] para remover e instale de novo.
  pause & exit /b 1
)
echo MXQ OS instalado.
echo.
choice /c SN /m "Usar o MXQ OS como tela inicial agora"
if errorlevel 2 goto fim_instalar
%ADBEXE% -s %DEV% shell cmd package set-home-activity %MXQ_HOME% > home_log.txt 2>&1
findstr /i "Success" home_log.txt >nul
if errorlevel 1 (
  echo.
  echo O sistema nao deixou trocar automaticamente. Faca pelo controle:
  echo  aperte o botao INICIO da TV Box, escolha "MXQ OS" e depois "Sempre".
) else (
  echo MXQ OS definido como tela inicial.
)
%ADBEXE% -s %DEV% shell input keyevent 3

:fim_instalar
echo.
echo ================================================================
echo  Pronto! Aperte o botao INICIO do controle para ver o MXQ OS.
echo  Para voltar para a tela de fabrica: abra este programa e
echo  escolha a opcao [2].
echo  Desligue "Internet Adb" na TV Box quando terminar.
echo ================================================================
pause
exit /b 0

REM ================== VOLTAR PARA FABRICA ==================
:fabrica
echo.
%ADBEXE% -s %DEV% shell cmd package set-home-activity %FAB_HOME% > home_log.txt 2>&1
findstr /i "Success" home_log.txt >nul
if errorlevel 1 (
  echo O sistema nao deixou trocar automaticamente. Faca pelo controle:
  echo  aperte INICIO, escolha a tela de fabrica e depois "Sempre".
) else (
  echo Tela de fabrica definida como tela inicial.
)
choice /c SN /m "Remover tambem o MXQ OS da TV Box"
if errorlevel 2 goto fim_fabrica
%ADBEXE% -s %DEV% shell pm uninstall %MXQ_PKG%
:fim_fabrica
%ADBEXE% -s %DEV% shell input keyevent 3
echo.
echo Pronto. Desligue "Internet Adb" na TV Box quando terminar.
pause
exit /b 0

REM ================== MEDIR ==================
:medir
set "OUT=%cd%\resultado_mxqos"
if not exist "%OUT%" mkdir "%OUT%"
%ADBEXE% -s %DEV% shell input keyevent 3
%ADBEXE% -s %DEV% shell dumpsys gfxinfo %MXQ_PKG% reset >nul 2>nul
echo.
echo ================================================================
echo  Troque a TV para a TV Box. No MXQ OS, navegue com as setas por
echo  uns 20 segundos: esquerda, direita, cima e baixo.
echo  Nao abra nenhum app. Depois volte aqui e aperte uma tecla.
echo ================================================================
pause >nul
> "%OUT%\medicao_mxqos.txt" echo ===== VERSAO =====
%ADBEXE% -s %DEV% shell dumpsys package %MXQ_PKG% | findstr /i "versionName versionCode" >> "%OUT%\medicao_mxqos.txt"
>> "%OUT%\medicao_mxqos.txt" echo ===== TELA INICIAL ATUAL =====
%ADBEXE% -s %DEV% shell cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.HOME >> "%OUT%\medicao_mxqos.txt" 2>&1
>> "%OUT%\medicao_mxqos.txt" echo ===== MEMORIA =====
%ADBEXE% -s %DEV% shell dumpsys meminfo %MXQ_PKG% >> "%OUT%\medicao_mxqos.txt" 2>&1
>> "%OUT%\medicao_mxqos.txt" echo ===== FLUIDEZ =====
%ADBEXE% -s %DEV% shell dumpsys gfxinfo %MXQ_PKG% >> "%OUT%\medicao_mxqos.txt" 2>&1
>> "%OUT%\medicao_mxqos.txt" echo ===== ERROS DO MXQ OS =====
%ADBEXE% -s %DEV% logcat -d -v time -b crash >> "%OUT%\medicao_mxqos.txt" 2>&1
>> "%OUT%\medicao_mxqos.txt" echo ===== MEMORIA TOTAL =====
%ADBEXE% -s %DEV% shell dumpsys meminfo | findstr /i "RAM" >> "%OUT%\medicao_mxqos.txt" 2>&1
echo.
echo Pronto! Envie para o Claude o arquivo medicao_mxqos.txt da pasta que vai abrir.
explorer "%OUT%"
pause
exit /b 0

:tentar
%ADBEXE% connect %1:5555 2>nul | findstr /i /c:"connected to" >nul && set "IP=%1"
exit /b 0
