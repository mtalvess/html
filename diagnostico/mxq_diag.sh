#!/system/bin/sh
# =============================================================================
# MXQ OS — FASE 1 — Script de diagnóstico de hardware (SOMENTE LEITURA)
# -----------------------------------------------------------------------------
# Roda DENTRO da TV Box, via:  adb shell sh /data/local/tmp/mxq_diag.sh
#
# Garantias deste script:
#   - Não grava nada no sistema (apenas lê arquivos e consulta serviços).
#   - Não exige root. Se algo exigir root, o item aparece como indisponível.
#   - Não altera configurações, não instala, não remove, não reinicia.
#   - Compatível com o shell do Android (mksh/toybox). Sem recursos de bash.
#
# Toda a saída vai para stdout. O wrapper no computador salva em arquivo.
# =============================================================================

VERSAO_DIAG="1.0"

sec() {
    echo ""
    echo "=============================================================="
    echo "== $1"
    echo "=============================================================="
}

# run "descrição" comando...  -> executa e mostra a saída, ou marca falha
run() {
    desc="$1"; shift
    echo ""
    echo "--- $desc"
    echo "\$ $*"
    out=$("$@" 2>&1)
    rc=$?
    if [ -n "$out" ]; then
        echo "$out"
    fi
    [ $rc -ne 0 ] && echo "[indisponível/erro: código $rc]"
    return 0
}

# show "descrição" arquivo  -> mostra conteúdo de arquivo se legível
show() {
    desc="$1"; f="$2"
    echo ""
    echo "--- $desc"
    echo "# $f"
    if [ -r "$f" ]; then
        # device-tree usa \0 como separador; troca por espaço
        tr '\000' ' ' < "$f" 2>/dev/null
        echo ""
    else
        echo "[não legível ou inexistente]"
    fi
}

prop() {
    v=$(getprop "$1" 2>/dev/null)
    [ -z "$v" ] && v="(vazio)"
    echo "$1 = $v"
}

echo "MXQ OS — Relatório de diagnóstico v$VERSAO_DIAG"
echo "Data no aparelho: $(date 2>/dev/null)"
echo "Usuário do shell: $(id 2>/dev/null)"

# -----------------------------------------------------------------------------
sec "1. IDENTIDADE DECLARADA (build.prop — pode ser falsificada pelo fabricante)"
for p in ro.product.brand ro.product.manufacturer ro.product.model \
         ro.product.name ro.product.device ro.product.board \
         ro.build.product ro.build.fingerprint ro.build.description \
         ro.build.display.id ro.build.version.release ro.build.version.sdk \
         ro.build.version.security_patch ro.build.version.incremental \
         ro.build.type ro.build.tags ro.build.date ro.build.user ro.build.host \
         ro.vendor.build.fingerprint ro.product.first_api_level \
         ro.build.characteristics ro.product.locale persist.sys.timezone; do
    prop "$p"
done

# -----------------------------------------------------------------------------
sec "2. SoC / PROCESSADOR (fontes mais difíceis de falsificar)"
for p in ro.hardware ro.board.platform ro.boot.hardware ro.chipname \
         ro.soc.manufacturer ro.soc.model ro.product.cpu.abi \
         ro.product.cpu.abilist ro.product.cpu.abilist32 \
         ro.product.cpu.abilist64 ro.arch ro.hardware.chipname; do
    prop "$p"
done
show "Device Tree: modelo da placa" /proc/device-tree/model
show "Device Tree: compatible (identifica SoC e placa)" /proc/device-tree/compatible
show "Device Tree: serial-number" /proc/device-tree/serial-number
show "/proc/cpuinfo completo" /proc/cpuinfo
run  "Núcleos online" cat /sys/devices/system/cpu/online
run  "Núcleos possíveis" cat /sys/devices/system/cpu/possible
echo ""
echo "--- Frequências e governor por núcleo"
for c in /sys/devices/system/cpu/cpu[0-9]*; do
    [ -d "$c" ] || continue
    n=$(basename "$c")
    mn=$(cat "$c/cpufreq/cpuinfo_min_freq" 2>/dev/null)
    mx=$(cat "$c/cpufreq/cpuinfo_max_freq" 2>/dev/null)
    gv=$(cat "$c/cpufreq/scaling_governor" 2>/dev/null)
    echo "$n: min=${mn:-?} kHz  max=${mx:-?} kHz  governor=${gv:-?}"
done
run "Frequências disponíveis (cpu0)" cat /sys/devices/system/cpu/cpu0/cpufreq/scaling_available_frequencies
run "uname -a" uname -a
run "Arquitetura do kernel" uname -m

# -----------------------------------------------------------------------------
sec "3. KERNEL"
show "/proc/version" /proc/version
show "Linha de boot do kernel (pode exigir root)" /proc/cmdline
run  "Módulos carregados (drivers)" cat /proc/modules

# -----------------------------------------------------------------------------
sec "4. MEMÓRIA RAM"
show "/proc/meminfo" /proc/meminfo
for p in ro.config.low_ram dalvik.vm.heapsize dalvik.vm.heapgrowthlimit \
         dalvik.vm.heapstartsize ro.sys.fw.bg_apps_limit \
         ro.lmk.critical_upgrade sys.sysctl.extra_free_kbytes; do
    prop "$p"
done
run "Resumo de memória do sistema" sh -c "dumpsys meminfo | tail -n 25"
run "zram/swap" cat /proc/swaps
run "Tamanho do zram0 (bytes)" cat /sys/block/zram0/disksize

# -----------------------------------------------------------------------------
sec "5. ARMAZENAMENTO"
run  "df (uso por partição montada)" df -h
run  "df sem -h (fallback)" df
show "/proc/partitions (tamanho real em blocos de 1 KiB)" /proc/partitions
echo ""
echo "--- Tamanho bruto dos dispositivos de bloco (setores de 512 bytes)"
for b in /sys/block/*; do
    [ -r "$b/size" ] || continue
    echo "$(basename "$b"): $(cat "$b/size" 2>/dev/null) setores"
done
echo ""
echo "--- Identificação do eMMC/NAND (se legível)"
for d in /sys/block/mmcblk*/device; do
    [ -d "$d" ] || continue
    echo "$d"
    for k in type name manfid oemid date cid fwrev hwrev; do
        [ -r "$d/$k" ] && echo "  $k = $(cat "$d/$k" 2>/dev/null)"
    done
done
run "Partições por nome (by-name)" sh -c "ls -l /dev/block/by-name/ 2>/dev/null || ls -l /dev/block/platform/*/by-name/ 2>/dev/null || ls -l /dev/block/platform/*/*/by-name/ 2>/dev/null"
run "Pontos de montagem" cat /proc/mounts

# -----------------------------------------------------------------------------
sec "6. BOOTLOADER / BOOT / SEGURANÇA"
for p in ro.bootloader ro.boot.bootloader ro.boot.mode ro.bootmode \
         ro.boot.verifiedbootstate ro.boot.flash.locked ro.boot.vbmeta.device_state \
         ro.boot.veritymode ro.boot.slot_suffix ro.build.ab_update \
         ro.treble.enabled ro.vndk.version ro.boot.dynamic_partitions \
         ro.secure ro.debuggable ro.adb.secure service.adb.root \
         ro.crypto.state ro.crypto.type ro.oem_unlock_supported \
         sys.oem_unlock_allowed ro.frp.pst ro.boot.serialno ro.serialno; do
    prop "$p"
done
run "SELinux" getenforce
run "Existe binário su? (indica root pré-instalado)" sh -c "which su; ls -l /system/xbin/su /system/bin/su /sbin/su 2>&1"
run "Recovery: arquivos relacionados" sh -c "ls -l /cache/recovery /system/recovery-from-boot.p 2>&1"

# -----------------------------------------------------------------------------
sec "7. GPU / GRÁFICOS"
for p in ro.hardware.egl ro.opengles.version ro.hardware.gralloc \
         ro.hardware.hwcomposer ro.hardware.vulkan debug.hwui.renderer \
         ro.sf.lcd_density ro.surface_flinger.max_frame_buffer_acquired_buffers; do
    prop "$p"
done
run "GLES/GPU reportados pelo SurfaceFlinger" sh -c "dumpsys SurfaceFlinger | grep -i -E 'GLES|EGL|GPU|vendor|renderer' | head -n 20"
run "Mali/GPU sysfs" sh -c "ls /sys/class/misc/mali0 /sys/devices/platform/*gpu* /sys/devices/platform/*mali* 2>&1 | head -n 20"

# -----------------------------------------------------------------------------
sec "8. TELA / HDMI / RESOLUÇÃO"
run "Resolução (wm size)" wm size
run "Densidade (wm density)" wm density
run "Displays e modos suportados" sh -c "dumpsys display | grep -i -E 'mBaseDisplayInfo|supportedModes|mode |DisplayDeviceInfo|HDR|refresh' | head -n 40"
run "Modo HDMI (Amlogic, se existir)" sh -c "cat /sys/class/display/mode /sys/class/amhdmitx/amhdmitx0/disp_cap 2>&1"
run "Modo HDMI (Rockchip/Allwinner, se existir)" sh -c "cat /sys/class/drm/*/modes /sys/class/drm/*/status 2>&1 | head -n 40"

# -----------------------------------------------------------------------------
sec "9. CODECS DE VÍDEO E DRM"
echo ""
echo "--- Arquivos de declaração de codecs"
for f in /vendor/etc/media_codecs.xml /system/etc/media_codecs.xml \
         /vendor/etc/media_codecs_performance.xml /system/etc/media_codecs_performance.xml \
         /odm/etc/media_codecs.xml; do
    [ -r "$f" ] && echo "encontrado: $f"
done
run "Codecs declarados (nomes e tipos)" sh -c "cat /vendor/etc/media_codecs*.xml /system/etc/media_codecs*.xml 2>/dev/null | grep -i -E '<MediaCodec|<Type|<Limit name=\"size\"|<Feature' | head -n 150"
run "Arquivos incluídos (xi:include)" sh -c "cat /vendor/etc/media_codecs.xml /system/etc/media_codecs.xml 2>/dev/null | grep -i include"
run "Plugins DRM presentes (Widevine etc.)" sh -c "ls -l /vendor/lib/mediadrm /system/lib/mediadrm /vendor/lib64/mediadrm /system/lib64/mediadrm 2>&1"
run "Serviço DRM" sh -c "dumpsys media.drm 2>&1 | head -n 30"
run "Serviços HAL de DRM em execução" sh -c "ps -A 2>/dev/null | grep -i -E 'drm|widevine|clearkey' || ps | grep -i -E 'drm|widevine|clearkey'"

# -----------------------------------------------------------------------------
sec "10. REDE: WI-FI / ETHERNET / BLUETOOTH"
run "Interfaces de rede" sh -c "ip addr 2>/dev/null || ifconfig"
run "Driver da interface wlan0" sh -c "cat /sys/class/net/wlan0/device/uevent 2>&1; ls -l /sys/class/net/wlan0/device/driver 2>&1"
run "Driver da interface eth0" sh -c "cat /sys/class/net/eth0/device/uevent 2>&1; ls -l /sys/class/net/eth0/device/driver 2>&1"
run "Velocidade eth0 (Mbps, se conectado)" cat /sys/class/net/eth0/speed
run "Chip Wi-Fi (props)" sh -c "getprop | grep -i -E 'wifi|wlan' | head -n 30"
run "Estado do Wi-Fi (resumo)" sh -c "dumpsys wifi | grep -i -E 'Wi-Fi is|mWifiInfo|frequency|Supported|5GHz|band' | head -n 20"
run "Conectividade" sh -c "dumpsys connectivity | grep -i -E 'NetworkAgentInfo|Active default' | head -n 10"
run "Bluetooth" sh -c "dumpsys bluetooth_manager 2>&1 | head -n 25"
run "Chip Bluetooth (props)" sh -c "getprop | grep -i -E 'bluetooth|bt\\.' | head -n 20"

# -----------------------------------------------------------------------------
sec "11. RECURSOS DO SISTEMA (features) — define se é Android TV ou ROM de tablet"
run "Lista de features" pm list features
run "Bibliotecas compartilhadas" pm list libraries

# -----------------------------------------------------------------------------
sec "12. LAUNCHER ATUAL E APPS RELEVANTES"
run "Launcher (HOME) resolvido" cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.HOME
run "Todas as activities HOME" sh -c "cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.HOME 2>&1"
run "Apps com launcher de TV (LEANBACK_LAUNCHER)" sh -c "cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER 2>&1"
run "Pacotes de interesse (YouTube, Netflix, Globo, navegadores, Google)" sh -c "pm list packages -f 2>/dev/null | grep -i -E 'youtube|netflix|globo|chrome|browser|firefox|webview|google|opera|brave|kiwi|tvbro|puffin|vewd|launcher|leanback|tv\\.'"
run "Versões dos pacotes de interesse" sh -c "for p in \$(pm list packages 2>/dev/null | sed 's/package://' | grep -i -E 'youtube|netflix|globo|chrome|browser|firefox|webview|gms|vending|launcher|leanback'); do echo \"\$p: \$(dumpsys package \$p | grep -m1 versionName)\"; done"
run "WebView em uso" sh -c "dumpsys webviewupdate 2>&1 | head -n 20"
run "Total de pacotes" sh -c "pm list packages | wc -l"
run "Pacotes de terceiros (instalados pelo usuário/fabricante)" pm list packages -3

# -----------------------------------------------------------------------------
sec "13. ÁUDIO"
run "Dispositivos de áudio" sh -c "dumpsys audio 2>&1 | grep -i -E 'devices|HDMI|SPDIF|output|Stream' | head -n 30"
run "Placas de som (ALSA)" cat /proc/asound/cards
run "Props de áudio" sh -c "getprop | grep -i audio | head -n 30"

# -----------------------------------------------------------------------------
sec "14. ENTRADA (controle remoto)"
run "Dispositivos de entrada" sh -c "dumpsys input 2>&1 | grep -i -E 'Device [0-9]+:|Name:|Sources:|KeyLayoutFile' | head -n 60"
show "Dispositivos de entrada (kernel)" /proc/bus/input/devices

# -----------------------------------------------------------------------------
sec "15. ESTADO ATUAL DE CARGA (linha de base antes do MXQ OS)"
show "Load average" /proc/loadavg
run  "Uptime" uptime
run  "Top processos (1 amostra)" sh -c "top -n 1 -b 2>/dev/null | head -n 30 || top -n 1 | head -n 30"
run  "Temperatura (zonas térmicas)" sh -c "for z in /sys/class/thermal/thermal_zone*; do echo \"\$(cat \$z/type 2>/dev/null): \$(cat \$z/temp 2>/dev/null)\"; done"

# -----------------------------------------------------------------------------
sec "16. PROPRIEDADES COMPLETAS (referência para análise)"
getprop 2>&1

echo ""
echo "=============================================================="
echo "== FIM DO RELATÓRIO"
echo "=============================================================="
