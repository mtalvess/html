# MXQ OS — FASE 1: Resultado do diagnóstico

**Coleta:** 2026-11-27, via `MXQ_Diagnostico.exe` (ADB por rede), aparelho ligado havia ~5 min.
**Arquivos analisados:** `relatorio_mxq.txt`, `log_netflix.txt`, `log_globoplay.txt` (não versionados:
contêm número de série e endereços de rede).

## 1. Hardware real x anunciado

| Item | Anunciado | Real (medido) | Evidência |
|---|---|---|---|
| Processador | — | **Rockchip RK3229**, 4× ARM Cortex-A7, 408–1200 MHz, **32 bits** | `device-tree compatible = rockchip,rk3229`; `cpuinfo` Hardware RK3229, CPU part `0xc07` (Cortex-A7); ABI só `armeabi-v7a` |
| GPU | — | **Mali-400 MP, OpenGL ES 2.0** | SurfaceFlinger |
| RAM | 4 GB | **≈ 1 GB** (o sistema exibe 4 GB, valor adulterado) | `LowTotal 530.384 kB + HighTotal 491.516 kB = 1.021.900 kB`; `tmpfs` padrão = 499 MB (metade da RAM); `CommitLimit 510.948 kB`; `dumpsys meminfo` acusa "Lost RAM 2,0 GB" |
| Armazenamento | 64 GB | **8 GB** (eMMC de 7,3 GiB; 4,8 GB para apps/dados, 3,4 GB livres) | `/proc/partitions mmcblk0 = 7.634.944 KiB`; eMMC "M8G1WA", fabricado 03/2014 |
| Android | 10 | **Android 7.1.2 (API 25)**, patch de segurança de 2017-04 | `ro.build.version.*` |
| Kernel | — | **Linux 3.10.104** (compilado em 2020-04-27) | `uname`, `/proc/version` |
| Build | — | `userdebug`, `test-keys`, SELinux **desativado**, `su` presente em `/system/xbin` | seção 6 |
| Interface | 4K | Interface desenhada em **1280×720**, único modo listado | `wm size`, `dumpsys display` |
| Decodificação | 4K | Decodificador de hardware H.264/H.265/VP9 até 4096×2160 declarado | `media_codecs_rk_vpu.xml` |
| DRM | — | **Widevine L3** (somente software) | log: `Could not load liboemcrypto.so. Falling back to L3` |
| Wi-Fi | 2,4/5 GHz | Chip **SSV6006C** (a banda de 5 GHz não foi confirmada pelo relatório) | driver `SSV WLAN driver`, `SSV6006C0` |
| Ethernet | — | **100 Mbps**, em uso | `/sys/class/net/eth0/speed` |
| Bluetooth | — | Desligado / serviço indisponível | `dumpsys bluetooth_manager` |
| Áudio | — | HDMI e SPDIF (`RK_RK322x`) | `dumpsys audio`, ALSA |
| Controle | — | Infravermelho (`110b0030.pwm`) | `/proc/bus/input/devices` |
| Launcher | — | `com.droidlogic.mboxlauncher` | `resolve-activity HOME` |

O firmware também declara recursos que uma TV Box não possui (telefonia, câmera, GPS, sensores,
touchscreen). Esse tipo de falsificação pode fazer apps escolherem a versão errada (celular em vez de TV).

## 2. Apps relevantes instalados

| App | Pacote | Versão | Observação |
|---|---|---|---|
| Netflix | `com.netflix.mediaclient` | 4.16.1 build 200147 | Versão de **celular**, muito antiga, pré-instalada pelo fabricante |
| YouTube | `com.google.android.youtube.tv` | 2.02.14 | Versão de TV, muito antiga |
| Globoplay | `com.globo.globotv` | 3.566.0 | Abre na tela de **celular** (`splashmobile`) |
| Chrome / WebView | `com.android.chrome` / `com.google.android.webview` | 55.0.2883.91 | De 2016; sem atualizações de segurança |
| Navegador Lightning | `acr.browser.barebones` | 4.4.2 | — |
| Outros de terceiros | `com.mm.droid.livetv.tve`, `com.simple.appstore.flymarket` | — | Pré-instalados pelo fabricante |
| Processos de fábrica em execução | `com.cghs.stresstest`, `com.example.changeled`, `com.rockchips.mediacenter`, `FD655_Demo` | — | `FD655_Demo` consome ~4,5% de CPU continuamente |

## 3. O que os logs mostram

**Netflix:** abriu 3 vezes e travou 3 vezes ("Application Not Responding"). Levou de 7 a 16 s para
desenhar a primeira tela. No momento do travamento, a CPU estava em **86%**, sendo **50% "iowait"**
(esperando o armazenamento). O DRM inicializou em **Widevine L3**.

**Globoplay:** travou na tela de abertura (ANR). CPU em **85%**, sendo **67% "iowait"**.

**Em segundo plano, nos dois testes:** a Play Store baixando e instalando atualizações
(TalkBack, Google Play Services, Globoplay), `kswapd0` (falta de memória) e `mmcqd/0` (fila do eMMC).

**Diagnóstico (conclusão a partir das evidências):**
1. **Causa principal dos travamentos e da tela preta: falta de RAM (≈1 GB) somada a um eMMC lento.**
   Sem memória, o sistema relê dados do armazenamento o tempo todo; os apps ficam esperando e o
   Android declara que eles não respondem. A tela preta é a janela do app que não chegou a ser desenhada.
2. **Agravante: tarefas de fundo** (atualizações da Play Store e serviços de fábrica) competindo pelo
   mesmo armazenamento e pela mesma memória.
3. **Limite que não se corrige por software: Widevine L3 e aparelho não certificado.** Mesmo funcionando,
   a Netflix fica limitada a resolução baixa, e a compatibilidade dela com este aparelho não é garantida.
4. **Apps na versão errada ou desatualizada** (Netflix e Globoplay em modo celular).

## 4. Riscos de segurança encontrados
- **ADB por rede aberto sem autorização** (`ro.adb.secure=0` + "Internet Adb" ligado): qualquer aparelho
  da rede consegue controlar a TV Box. **Desligar "Internet Adb" quando não estiver em uso.**
- Build `test-keys`, SELinux desativado, `su` no sistema, patch de 2017, Chrome 55.

## 5. Implicações para o MXQ OS
- `minSdk` 25 (Android 7.1), APK 32 bits (Kotlin puro não depende de ABI), layout para 1280×720 a 160 dpi.
- Orçamento de memória rigoroso: o launcher deve ocupar o mínimo e não manter nada em segundo plano.
- Animações só de escala e transparência; nada de blur (Mali-400, GLES 2.0).
- Nenhum ganho de desempenho virá de "trocar o Android": o limite é RAM, armazenamento e certificação.
  A avaliação de firmware (Fases 17–19) continua possível, mas **não resolveria** Netflix e Globoplay.

## 6. Próximo passo proposto (aguardando confirmação)
Otimização **reversível**, sem root e sem alterar o firmware:
1. Desligar a atualização automática da Play Store (pelo menos fora de horário de uso).
2. Desativar (`pm disable-user`, reversível com `pm enable`) apps e serviços de fábrica sem utilidade.
3. Medir de novo, com o mesmo programa, e comparar com esta linha de base.
4. Em seguida, Fase 2 (arquitetura) e o launcher leve do MXQ OS.
