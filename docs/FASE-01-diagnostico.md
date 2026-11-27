# MXQ OS — FASE 1: Diagnóstico real do hardware e planejamento de compatibilidade

**Status:** kit de diagnóstico pronto · **coleta no aparelho pendente** (nenhum dado real foi obtido ainda)

## 1. Por que esta fase vem primeiro

As especificações anunciadas (4 GB de RAM, 64 GB, Android 10, "5G") **não foram verificadas**.
Em TV Boxes genéricas vendidas como "MXQ Pro", é comum que o firmware de fábrica altere
o `build.prop`, o relatório de memória ou o relatório de armazenamento para exibir números
maiores do que os reais. Por isso, nenhum componente do MXQ OS vai depender de suposições:
tudo que depende de hardware só será decidido depois que este relatório existir.

Observação: "5G" nesses aparelhos normalmente se refere a **Wi-Fi de 5 GHz**, não a rede
celular 5G. Isso também será confirmado pelo diagnóstico.

## 2. O que o kit faz

| Arquivo | Função |
|---|---|
| `diagnostico/mxq_diag.sh` | Roda **dentro** da TV Box. Apenas lê informações. Sem root. |
| `diagnostico/coletar.bat` | Windows: envia o script, executa, salva `relatorio_mxq.txt`, apaga o script do aparelho. |
| `diagnostico/coletar.sh` | O mesmo para Linux/macOS. |

O script **não**: grava no sistema, instala apps, muda configurações, reinicia, exige root
ou acessa dados pessoais. A única escrita é o próprio script em `/data/local/tmp`, que o
wrapper remove ao final.

O relatório contém número de série e nomes de rede. Revise antes de publicar em lugar público.

## 3. Como executar (passo a passo)

### 3.1 No computador
1. Baixe o **Android SDK Platform-Tools** oficial do Google (contém `adb`).
2. Baixe a pasta `diagnostico/` deste repositório.

### 3.2 Na TV Box — habilitar a depuração
Os menus variam por firmware; o caminho mais comum é:
1. **Configurações → Sobre / Preferências do dispositivo → Sobre**.
2. Clique **7 vezes** em **Número da versão (Build)** até aparecer "Você é um desenvolvedor".
3. Volte e abra **Opções do desenvolvedor**.
4. Ative **Depuração USB** e, se existir, **Depuração por rede / ADB por Wi-Fi**.
5. Anote o IP da TV Box (Configurações → Rede, ou no roteador).

Se não existir nenhuma opção de depuração, **não force nada**: me avise e usaremos o
plano alternativo (seção 6).

### 3.3 Coletar
- Windows: `coletar.bat 192.168.X.Y`
- Linux/macOS: `./coletar.sh 192.168.X.Y`

Na primeira conexão a TV exibirá **"Permitir depuração?"** — confirme com o controle.
Ao final, envie o arquivo `relatorio_mxq.txt` (pode commitá-lo em `diagnostico/` ou colar aqui).

Muitas TV Boxes também aceitam ADB por **cabo USB A-A** na porta OTG, mas a rede é mais simples.

## 4. O que cada seção do relatório revela

| Seção | Pergunta respondida | Fonte confiável? |
|---|---|---|
| 1. Identidade declarada | O que o fabricante **diz** | Baixa — editável |
| 2. SoC / CPU | Fabricante e modelo reais do chip, núcleos, frequência, 32/64 bits | Alta (`device-tree`, `cpuinfo` CPU part) |
| 3. Kernel | Versão real do kernel, drivers | Alta |
| 4. RAM | RAM física real, `low_ram`, heap por app | Média-alta |
| 5. Armazenamento | Tamanho real do eMMC/NAND, partições, fabricante da memória | Alta (`/proc/partitions`, `/sys/block`) |
| 6. Boot / segurança | Bootloader, verified boot, root, SELinux, A/B, Treble | Média |
| 7. GPU | Modelo da GPU, versão OpenGL ES | Alta |
| 8. Tela / HDMI | Resolução de interface vs. saída HDMI, modos suportados | Alta |
| 9. Codecs / DRM | H.264/H.265/VP9/AV1, limites 4K, presença de Widevine | Média |
| 10. Rede | Chip Wi-Fi, 5 GHz, Ethernet, Bluetooth | Alta |
| 11. Features | Se é **Android TV (leanback)** ou ROM de tablet adaptada | Alta |
| 12. Launcher e apps | Launcher atual, YouTube/Netflix/Globoplay/navegadores instalados, WebView | Alta |
| 13. Áudio | HDMI, SPDIF, placas de som | Alta |
| 14. Entrada | Controle remoto: infravermelho, Bluetooth, mapa de teclas | Alta |
| 15. Carga atual | Linha de base de RAM/CPU/temperatura **antes** do MXQ OS | Alta (medição real) |
| 16. getprop completo | Referência para cruzar dados | — |

### 4.1 Verificações cruzadas que farei para detectar especificações falsas
- **Android real:** `ro.build.version.sdk` (10 = API 29) cruzado com a versão do kernel.
  Android 10 exige kernel recente (4.9+ na prática para aparelhos lançados com ele);
  kernel 3.x indica que o sistema real é mais antigo, independentemente do nome exibido.
- **RAM real:** `MemTotal` do `/proc/meminfo` cruzado com o `dumpsys meminfo` e com a
  memória reservada no `cmdline`/device-tree. Um aparelho com 4 GB reais mostra ~3,7 GB.
- **Armazenamento real:** tamanho do `mmcblk0` em `/sys/block` (setores × 512) cruzado
  com `df`. Se `df` mostrar muito mais do que o dispositivo de bloco, o valor é falso.
- **SoC real:** `/proc/device-tree/compatible` (ex.: prefixos `amlogic,`, `rockchip,`,
  `allwinner,`) e códigos `CPU part` do `cpuinfo` (ex.: `0xd03` = Cortex-A53,
  `0xc07` = Cortex-A7), em vez de `ro.product.model`.

Só vou nomear o chip depois de ver esses dados.

## 5. Plano de compatibilidade (decisões que dependem do relatório)

| Decisão do MXQ OS | Depende de | Opções conforme resultado |
|---|---|---|
| `minSdk` / `targetSdk` do APK | API real (seção 1) | API 29 se Android 10 confirmado; se for API 24–28, `minSdk` ajustado e APIs de Wi-Fi adaptadas |
| Tipo de launcher | Feature `android.software.leanback` (11) | Declarar `HOME` + `LEANBACK_LAUNCHER`; se for ROM de tablet, somente `HOME` |
| Orçamento de RAM do launcher | RAM real, `low_ram`, heap (4) | Meta preliminar: o menor possível; número definido após a linha de base |
| Resolução de layout | `wm size`/`density` (8) | Muitas boxes desenham a interface em 1280×720 ou 1920×1080 mesmo com HDMI 4K: layouts em `dp` com margem segura de TV |
| Animações | GPU, núcleos, frequência (2, 7) | Animações curtas de escala/alfa via `ViewPropertyAnimator`; nada de blur em tempo real se a GPU for fraca |
| Nome da rede Wi-Fi (SSID) | API (1) | Em Android 8.1+ ler o SSID exige permissão de localização concedida pelo usuário; sem ela, mostrar só "Conectado" |
| Apps principais | Pacotes instalados (12) | Usar **apenas** os identificadores encontrados no aparelho; se não existir, mensagem clara |
| Google / navegação | Navegadores e WebView (12) | Avaliado na Fase 7 com base na versão real do WebView e nos navegadores presentes |
| Atalhos de áudio/tela | Activities de configurações do firmware (12, 13) | Intents oficiais (`Settings.ACTION_*`), com fallback para as Configurações gerais |
| Controle remoto | Dispositivos de entrada (14) | Mapa de teclas real; tratar teclas específicas do controle quando existirem |
| Viabilidade de firmware (Fases 17–20) | SoC, placa, bootloader, partições (2, 5, 6) | Nenhuma decisão agora. **Nenhuma gravação** será sugerida sem identificação exata |

## 6. Plano alternativo (se ADB não estiver disponível)

Instalar manualmente apps de informação (por exemplo, AIDA64 ou CPU-Z, e DRM Info para
Widevine) e enviar capturas de tela. Limitação: esses apps leem várias das mesmas
propriedades que o firmware pode falsificar; o diagnóstico via ADB é mais confiável
porque lê `device-tree`, `/proc/partitions` e `/sys/block` diretamente.

Também ajuda: fotos da placa-mãe (apenas se você já souber abrir o aparelho com segurança,
desligado da tomada) mostrando o chip principal, os chips de RAM, o eMMC e o código da placa.
Isso é especialmente importante para as fases de firmware. Não é necessário agora.

## 7. Limitações conhecidas desta fase
- Partições `by-name`, `cmdline` e alguns dados de DRM podem exigir root; nesse caso o
  relatório marcará como "não legível" e isso é esperado.
- O nível de segurança Widevine (L1/L3) não é exposto ao shell de forma padronizada;
  será confirmado com o app DRM Info se necessário. O MXQ OS **não** altera DRM.
- Nenhum teste ou medição foi executado até agora. O script foi verificado apenas quanto
  à sintaxe e execução em ambiente Linux, não em uma TV Box real.

## 8. Critério para concluir a Fase 1
- [ ] Relatório `relatorio_mxq.txt` coletado no aparelho real
- [ ] SoC, RAM, armazenamento, Android e kernel reais identificados e documentados
- [ ] Tabela da seção 5 preenchida com valores reais
- [ ] Sua confirmação para avançar à Fase 2 (arquitetura técnica)
