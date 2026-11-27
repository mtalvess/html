#!/system/bin/sh
# =============================================================================
# MXQ OS — FASE 2 — Coleta de dados para construir o launcher
# Roda DENTRO da TV Box via adb shell. Não grava configurações, não instala,
# não desinstala. Única ação visível: abre YouTube, Netflix, Globoplay e Chrome
# para medir o tempo de abertura e volta para a tela inicial.
# =============================================================================

sec() { echo ""; echo "=============================================================="; echo "== $1"; echo "=============================================================="; }
run() { d="$1"; shift; echo ""; echo "--- $d"; echo "\$ $*"; o=$("$@" 2>&1); r=$?; [ -n "$o" ] && echo "$o"; [ $r -ne 0 ] && echo "[erro: $r]"; return 0; }
TMO=""; command -v timeout >/dev/null 2>&1 && TMO="timeout 45"

echo "MXQ OS — Coleta Fase 2 v1.0"
echo "Data no aparelho: $(date 2>/dev/null)"

sec "1. IDENTIDADE, DATA E IDIOMA"
for p in ro.product.model ro.board.platform ro.build.version.release ro.build.version.sdk \
         persist.sys.timezone persist.sys.locale ro.product.locale persist.sys.language persist.sys.country; do
    echo "$p = $(getprop $p)"
done
run "Data e hora (local do aparelho)" date
run "Data e hora (UTC)" date -u
run "Hora automática" settings get global auto_time
run "Fuso automático" settings get global auto_time_zone
run "Formato 24h" settings get system time_12_24
run "Idiomas do sistema" settings get system system_locales

sec "2. TELA"
run "Resolução" wm size
run "Densidade" wm density
run "Overscan" wm overscan
run "Escala da fonte" settings get system font_scale
run "Animações" sh -c "settings get global window_animation_scale; settings get global transition_animation_scale; settings get global animator_duration_scale"

sec "3. TODOS OS PACOTES"
run "Pacotes (com caminho)" pm list packages -f
run "Pacotes desativados" pm list packages -d
run "Pacotes de terceiros" pm list packages -3

sec "4. ATIVIDADES QUE PODEM SER ABERTAS"
run "LAUNCHER (celular)" cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER
run "LEANBACK_LAUNCHER (TV)" cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER
run "HOME" cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.HOME

sec "5. COMO ABRIR CADA APP PRINCIPAL"
for pkg in com.google.android.youtube.tv com.google.android.youtube com.netflix.mediaclient com.netflix.ninja \
           com.globo.globotv com.android.chrome acr.browser.barebones com.android.vending; do
    echo ""
    echo "### $pkg"
    if pm list packages "$pkg" 2>/dev/null | grep -qx "package:$pkg"; then
        echo "instalado: sim"
        dumpsys package "$pkg" 2>/dev/null | grep -m3 -E 'versionName|versionCode|enabled='
        echo "TV:      $(cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER $pkg 2>&1 | tail -n 1)"
        echo "Celular: $(cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER $pkg 2>&1 | tail -n 1)"
    else
        echo "instalado: não"
    fi
done

sec "6. ATALHOS DE CONFIGURAÇÃO DISPONÍVEIS"
for a in android.settings.SETTINGS android.settings.WIFI_SETTINGS android.settings.WIRELESS_SETTINGS \
         android.settings.DISPLAY_SETTINGS android.settings.SOUND_SETTINGS android.settings.DATE_SETTINGS \
         android.settings.LOCALE_SETTINGS android.settings.APPLICATION_SETTINGS \
         android.settings.MANAGE_APPLICATIONS_SETTINGS android.settings.DEVICE_INFO_SETTINGS \
         android.settings.INPUT_METHOD_SETTINGS android.settings.INTERNAL_STORAGE_SETTINGS \
         android.settings.ACCESSIBILITY_SETTINGS android.settings.APPLICATION_DEVELOPMENT_SETTINGS \
         android.settings.HOME_SETTINGS android.settings.CAPTIONING_SETTINGS; do
    echo "$a -> $(cmd package resolve-activity --brief -a $a 2>&1 | tail -n 1)"
done
echo ""
echo "--- Navegador e pesquisa"
echo "VIEW https -> $(cmd package resolve-activity --brief -a android.intent.action.VIEW -d https://www.google.com 2>&1 | tail -n 1)"
echo "WEB_SEARCH -> $(cmd package resolve-activity --brief -a android.intent.action.WEB_SEARCH 2>&1 | tail -n 1)"
echo "SEARCH     -> $(cmd package resolve-activity --brief -a android.intent.action.SEARCH 2>&1 | tail -n 1)"
echo "ASSIST     -> $(cmd package resolve-activity --brief -a android.intent.action.ASSIST 2>&1 | tail -n 1)"
echo "ACTIVITIES Settings TV:"
cmd package query-activities --brief -a android.intent.action.MAIN com.android.tv.settings 2>&1 | grep -v -E '^\s*priority' | head -n 60

sec "7. CONTROLE REMOTO"
run "Dispositivos de entrada" dumpsys input
for f in /system/usr/keylayout/110b0030_pwm.kl /vendor/usr/keylayout/110b0030_pwm.kl; do
    [ -r "$f" ] && { echo ""; echo "--- $f"; cat "$f"; }
done
run "Arquivos de mapa de teclas" ls /system/usr/keylayout

sec "8. TECLADO VIRTUAL E FONTES"
run "Teclados instalados" ime list -s
run "Teclado padrão" settings get secure default_input_method
run "Fontes do sistema" ls /system/fonts

sec "9. LAUNCHER ATUAL — CUSTO DE MEMÓRIA E FLUIDEZ (linha de base)"
run "Memória do launcher de fábrica" dumpsys meminfo com.droidlogic.mboxlauncher
run "Quadros (gfxinfo) do launcher de fábrica" dumpsys gfxinfo com.droidlogic.mboxlauncher
run "Memória total agora" sh -c "dumpsys meminfo | tail -n 6"

sec "10. TEMPO DE ABERTURA DOS APPS (abre cada app e volta ao início)"
input keyevent 3; sleep 3
for comp in com.droidlogic.mboxlauncher/.Launcher; do
    run "Abrir $comp" $TMO am start -W -n "$comp"
    sleep 3
done
for pkg in com.google.android.youtube.tv com.netflix.mediaclient com.globo.globotv com.android.chrome; do
    pm list packages "$pkg" 2>/dev/null | grep -qx "package:$pkg" || continue
    c=$(cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER $pkg 2>/dev/null | tail -n 1)
    case "$c" in */*) ;; *) c=$(cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER $pkg 2>/dev/null | tail -n 1) ;; esac
    case "$c" in */*) run "Abrir $pkg ($c)" $TMO am start -W -n "$c" ;; *) echo "--- $pkg: sem atividade de abertura" ;; esac
    sleep 8
    input keyevent 3
    sleep 4
done
run "Memória total depois dos testes" sh -c "dumpsys meminfo | tail -n 6"
show_load() { echo ""; echo "--- Carga"; cat /proc/loadavg; }
show_load

echo ""
echo "=============================================================="
echo "== FIM DA COLETA FASE 2"
echo "=============================================================="
