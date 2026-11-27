@echo off
REM ==========================================================================
REM MXQ OS - Otimizacao segura e reversivel da TV Box (RK3229)
REM - Desativa apps de fabrica sem utilidade (pm disable-user, reversivel)
REM - Reduz a duracao das animacoes do sistema para 0.5 (reversivel)
REM - Mede de novo (diagnostico + teste Netflix/Globoplay)
REM - Opcao "Desfazer tudo" restaura o estado salvo
REM Nao usa root, nao apaga nada, nao altera o firmware.
REM ==========================================================================
setlocal
cd /d "%~dp0"
title MXQ OS - Otimizacao da TV Box
set "RAW=https://raw.githubusercontent.com/mtalvess/html/ccr-33af1329-ujb634/diagnostico"
set "PKGS=com.cghs.stresstest com.mm.droid.livetv.tve com.simple.appstore.flymarket com.google.android.marvin.talkback com.rockchips.mediacenter com.rockchip.devicetest com.DeviceTest com.example.txczdevicetest com.adups.fota"
set "ANIMS=window_animation_scale transition_animation_scale animator_duration_scale"

echo ================================================================
echo   MXQ OS - Otimizacao da TV Box
echo ================================================================
echo  Na TV Box, confira em Opcoes de programador:
echo   - "Depuracao USB" ligada
echo   - "Internet Adb" ligada  - desligue de novo quando terminar
echo.
echo  [1] Otimizar a TV Box
echo  [2] Desfazer tudo - voltar como estava antes
echo  [3] Modo EXTRA LEVE: tudo do [1] + sem animacoes, sem assistente
echo      de voz e sem Play Store. Para instalar apps, use o [2] antes.
echo ================================================================
choice /c 123 /n /m "Escolha 1, 2 ou 3: "
set "OPC=%errorlevel%"
set "MODO=otimizar"
set "EXTRA="
set "ANIMVAL=0.5"
if "%OPC%"=="2" set "MODO=desfazer"
if "%OPC%"=="3" set "EXTRA=1"
if "%OPC%"=="3" set "ANIMVAL=0"

REM ---------- adb ----------
set "ADBEXE="
if exist "adb.exe" set "ADBEXE=adb.exe"
if exist "platform-tools\adb.exe" set "ADBEXE=platform-tools\adb.exe"
if not defined ADBEXE (
  echo.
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
if not exist mxq_diag.sh curl -L -s -o mxq_diag.sh %RAW%/mxq_diag.sh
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
echo Conectado em %IP%.

REM Trava de seguranca: so continua se for a TV Box RK3229 diagnosticada
set "PLAT="
for /f "usebackq delims=" %%p in (`%ADBEXE% -s %DEV% shell getprop ro.board.platform`) do set "PLAT=%%p"
echo %PLAT% | findstr /i "rk322x" >nul
if errorlevel 1 (
  echo.
  echo [PARADO] O aparelho em %IP% nao e a TV Box RK3229 - plataforma: %PLAT%
  echo Nada foi alterado.
  pause & exit /b 1
)
echo Aparelho confirmado: TV Box Rockchip %PLAT%.

if "%MODO%"=="desfazer" goto desfazer

REM ================== OTIMIZAR ==================
echo.
echo ================================================================
echo  O QUE VAI MUDAR - tudo pode ser desfeito pela opcao [2]:
echo.
echo  Apps desativados - nao sao apagados:
echo   - com.cghs.stresstest .............. teste de estresse da fabrica
echo   - com.mm.droid.livetv.tve .......... TV ao vivo pre-instalada
echo   - com.simple.appstore.flymarket .... loja alternativa da fabrica
echo   - com.google.android.marvin.talkback leitor de tela - acessibilidade
echo   - com.rockchips.mediacenter ........ central de midia / DLNA
echo   - com.rockchip.devicetest .......... teste de fabrica Rockchip
echo   - com.DeviceTest ................... teste de fabrica
echo   - com.example.txczdevicetest ....... teste de fabrica
echo   - com.adups.fota ................... atualizador de fabrica Adups FOTA
echo.
if not defined EXTRA echo  Animacoes do sistema: duracao reduzida para a metade - 0.5
if defined EXTRA echo  Animacoes do sistema: DESLIGADAS
if defined EXTRA echo  - com.google.android.katniss ........ assistente de voz do Google
if defined EXTRA echo  - com.android.vending ............... Play Store - reative com o [2]
echo  Wi-Fi: desligado - voce usa o cabo de rede
echo  Localizacao: desligada - a TV Box nao tem GPS de verdade
echo  Cache dos apps: limpo - NAO apaga logins nem dados
echo.
echo  NAO mexe em: YouTube, Netflix, Globoplay, Chrome, Google Play Services,
echo  imagem, som, cabo de rede ou firmware.
echo ================================================================
choice /c SN /m "Aplicar essas mudancas"
if errorlevel 2 (
  echo Nada foi alterado.
  pause & exit /b 0
)

if not exist estado_salvo mkdir estado_salvo
if not exist "estado_salvo\animacoes.txt" (
  for %%n in (%ANIMS%) do call :salvar_anim %%n
)
if not exist "estado_salvo\wifi.txt" call :salvar_valor global wifi_on wifi.txt
if not exist "estado_salvo\localizacao.txt" call :salvar_valor secure location_providers_allowed localizacao.txt

echo.
for %%k in (%PKGS%) do call :desativar %%k
if defined EXTRA for %%k in (com.google.android.katniss com.android.vending) do call :desativar %%k
for %%n in (%ANIMS%) do %ADBEXE% -s %DEV% shell settings put global %%n %ANIMVAL%
echo  Animacoes ajustadas para %ANIMVAL%.
%ADBEXE% -s %DEV% shell svc wifi disable
echo  Wi-Fi desligado.
%ADBEXE% -s %DEV% shell settings put secure location_providers_allowed -gps
%ADBEXE% -s %DEV% shell settings put secure location_providers_allowed -network
echo  Localizacao desligada.
%ADBEXE% -s %DEV% shell pm trim-caches 64G >nul 2>nul && echo  Cache dos apps limpo. || echo  Cache: o sistema nao permitiu limpar, ignorado.

echo.
echo ================================================================
echo  Otimizacao aplicada.
echo.
echo  FALTAM ALGUNS AJUSTES MANUAIS na TV Box, com o controle.
echo  Faca agora e aperte uma tecla aqui depois de cada um.
echo ================================================================
call :passo 1 "PLAY STORE - o mais importante" "Play Store / Configuracoes / Atualizar apps automaticamente" "= Nao atualizar automaticamente"
call :passo 2 "RESOLUCAO" "Configuracoes / Tela ou Display / Resolucao HDMI" "= a resolucao nativa da TV LG, 720p ou 1080p. Nunca 4K."
call :passo 3 "SOM - so se o som sai pela propria TV" "Configuracoes / Som / Saida de audio" "= PCM ou Estereo, em vez de RAW, Bitstream ou Passthrough"
call :passo 4 "OPCIONAL - limite de processos" "Opcoes de programador / Limite de processos em segundo plano" "= No maximo 3 processos. Para voltar: Limite padrao"
echo.
echo  NAO ative "Nao manter atividades" nas Opcoes de programador.
echo.
choice /c SN /m "Reiniciar a TV Box agora e medir de novo"
if errorlevel 2 goto fim_otimizar

echo Reiniciando a TV Box...
%ADBEXE% -s %DEV% reboot
echo Aguardando a TV Box ligar de novo - ate 3 minutos...
timeout /t 45 /nobreak >nul
set /a T=0
set "BOOT="
:esperar_boot
%ADBEXE% connect %DEV% >nul 2>nul
for /f "usebackq delims=" %%b in (`%ADBEXE% -s %DEV% shell getprop sys.boot_completed 2^>nul`) do set "BOOT=%%b"
if "%BOOT%"=="1" goto ligada
set /a T+=1
if %T% GEQ 30 (
  echo A TV Box nao respondeu. Para medir, abra o MXQ_Diagnostico.exe.
  goto fim_otimizar
)
timeout /t 5 /nobreak >nul
goto esperar_boot

:ligada
echo TV Box ligada. Esperando 60 segundos para o sistema estabilizar...
timeout /t 60 /nobreak >nul

set "OUT=%cd%\resultado_depois"
if not exist "%OUT%" mkdir "%OUT%"
echo.
echo Medindo o hardware de novo...
%ADBEXE% -s %DEV% push mxq_diag.sh /data/local/tmp/mxq_diag.sh >nul
%ADBEXE% -s %DEV% shell sh /data/local/tmp/mxq_diag.sh > "%OUT%\relatorio_mxq.txt" 2>&1
%ADBEXE% -s %DEV% shell rm /data/local/tmp/mxq_diag.sh
call :capturar Netflix netflix
call :capturar Globoplay globoplay
echo.
echo ================================================================
echo  PRONTO! Envie para o Claude os 3 arquivos da pasta que vai abrir.
echo ================================================================
explorer "%OUT%"

:fim_otimizar
echo.
echo  Lembre-se: desligue "Internet Adb" na TV Box quando terminar.
echo  Para desfazer, abra este programa e escolha a opcao [2].
echo  NAO apague a pasta onde este programa salvou o estado.
pause
exit /b 0

REM ================== DESFAZER ==================
:desfazer
if not exist "estado_salvo\animacoes.txt" (
  echo Nenhum estado salvo encontrado nesta pasta. Nada a desfazer.
  pause & exit /b 0
)
echo.
choice /c SN /m "Reativar os apps e restaurar animacoes, Wi-Fi e Localizacao"
if errorlevel 2 exit /b 0
if exist "estado_salvo\desativados.txt" (
  for /f "usebackq delims=" %%k in ("estado_salvo\desativados.txt") do (
    %ADBEXE% -s %DEV% shell pm enable %%k
  )
)
for /f "usebackq tokens=1,2" %%a in ("estado_salvo\animacoes.txt") do call :restaurar_anim %%a %%b
set "WOLD="
if exist "estado_salvo\wifi.txt" set /p WOLD=<"estado_salvo\wifi.txt"
if "%WOLD%"=="1" %ADBEXE% -s %DEV% shell svc wifi enable
set "LOLD="
if exist "estado_salvo\localizacao.txt" set /p LOLD=<"estado_salvo\localizacao.txt"
if not "%LOLD%"=="" if not "%LOLD%"=="vazio" for %%x in (%LOLD%) do %ADBEXE% -s %DEV% shell settings put secure location_providers_allowed +%%x
for %%a in (com.google.android.youtube.tv com.netflix.mediaclient com.globo.globotv acr.browser.barebones com.android.chrome com.mxqos.launcher) do %ADBEXE% -s %DEV% shell cmd package compile --reset %%a >nul 2>nul
del "estado_salvo\desativados.txt" >nul 2>nul
del "estado_salvo\animacoes.txt" >nul 2>nul
del "estado_salvo\wifi.txt" >nul 2>nul
del "estado_salvo\localizacao.txt" >nul 2>nul
echo.
echo Tudo restaurado como antes.
echo Lembre-se: desligue "Internet Adb" na TV Box.
pause
exit /b 0

REM ================== FUNCOES ==================
:salvar_valor
set "V="
for /f "usebackq delims=" %%v in (`%ADBEXE% -s %DEV% shell settings get %1 %2`) do set "V=%%v"
if "%V%"=="" set "V=vazio"
if /i "%V%"=="null" set "V=vazio"
> "estado_salvo\%3" echo %V%
exit /b 0

:passo
echo.
echo  [%1] %~2
echo      %~3
echo      %~4
pause >nul
exit /b 0

:tentar
%ADBEXE% connect %1:5555 2>nul | findstr /i /c:"connected to" >nul && set "IP=%1"
exit /b 0

:salvar_anim
set "V="
for /f "usebackq delims=" %%v in (`%ADBEXE% -s %DEV% shell settings get global %1`) do set "V=%%v"
if "%V%"=="" set "V=null"
>> "estado_salvo\animacoes.txt" echo %1 %V%
exit /b 0

:restaurar_anim
if /i "%2"=="null" (
  %ADBEXE% -s %DEV% shell settings delete global %1 >nul
) else (
  %ADBEXE% -s %DEV% shell settings put global %1 %2
)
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

:capturar
echo.
echo Teste da %1
%ADBEXE% -s %DEV% logcat -c
%ADBEXE% -s %DEV% logcat -b crash -c >nul 2>nul
echo  *** Na TV: abra a %1 e tente assistir algo por 1 a 2 minutos. ***
echo  Depois volte aqui e aperte qualquer tecla.
pause >nul
%ADBEXE% -s %DEV% logcat -d -v time > "%OUT%\log_%2.txt" 2>&1
echo ===== CRASHES =====>> "%OUT%\log_%2.txt"
%ADBEXE% -s %DEV% logcat -b crash -d -v time >> "%OUT%\log_%2.txt" 2>&1
echo ===== MEMORIA =====>> "%OUT%\log_%2.txt"
%ADBEXE% -s %DEV% shell dumpsys meminfo >> "%OUT%\log_%2.txt" 2>&1
echo  Teste da %1 salvo.
exit /b 0
