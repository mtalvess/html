@echo off
REM ==========================================================================
REM MXQ OS - FASE 1 - Captura do registro de erros durante o problema
REM Uso:  capturar_erro.bat 192.168.0.50
REM Grava o log do sistema enquanto voce reproduz a tela preta / fechamento.
REM Somente leitura: nao altera nada no aparelho.
REM ==========================================================================
setlocal
cd /d "%~dp0"

if not "%~1"=="" adb connect %~1:5555
adb devices
echo.

set /p APP=Qual app vai testar? (ex: netflix, globoplay, youtube):
if "%APP%"=="" set APP=app

echo.
echo Limpando o registro antigo...
adb logcat -c
adb logcat -b crash -c 2>nul

echo.
echo ================================================================
echo  AGORA, na TV: abra o %APP% e tente assistir algo ate o problema
echo  acontecer (tela preta, fechar sozinho ou travar).
echo  Quando o problema acontecer, volte aqui e aperte uma tecla.
echo ================================================================
pause

echo Salvando...
adb logcat -d -v time > log_%APP%.txt 2>&1
echo. >> log_%APP%.txt
echo ===== CRASHES ===== >> log_%APP%.txt
adb logcat -b crash -d -v time >> log_%APP%.txt 2>&1
echo. >> log_%APP%.txt
echo ===== MEMORIA NO MOMENTO ===== >> log_%APP%.txt
adb shell cat /proc/meminfo >> log_%APP%.txt 2>&1
adb shell dumpsys meminfo >> log_%APP%.txt 2>&1

echo.
echo Pronto. Arquivo salvo em: %cd%\log_%APP%.txt
echo Revise antes de compartilhar: o log pode conter nome de rede ou de conta.
endlocal
