# MXQ OS — FASE 2: Arquitetura técnica

**Base:** `FASE-01-resultado.md` + coleta Fase 2 (`coleta_fase2.txt`, 2026-11-27, após o `MXQ_Otimizar`).
**Status:** proposta — aguardando confirmação para a Fase 3.

## 1. Novos fatos da coleta

### 1.1 Otimização aplicada (confirmado)
- Animações em 0,5; desativados: talkback, livetv.tve, mediacenter, stresstest, flymarket.
- `com.google.android.webview` aparece desativado: comportamento normal do Android 7, que usa o
  Chrome como provedor de WebView quando ele está instalado. Não foi alterado pelo otimizador.

### 1.2 Relógio interno 3 horas errado (achado importante)
- Aparelho: `date -u` = 16:32 "UTC". Relógio real no mesmo momento: ~19:32 UTC.
- `persist.sys.timezone` vazio (fuso = GMT) e `auto_time = 0` (hora manual). A hora foi acertada
  "na mão" para parecer certa, mas com o fuso errado. Por dentro, o aparelho está 3 h atrasado.
- Impacto provável: serviços com login e licença de vídeo (Globoplay, Netflix, Google) validam a
  hora. Um relógio 3 h atrasado pode causar falhas de autenticação/licença. **Hipótese a confirmar**
  depois da correção, com nova captura.
- Correção (manual, na TV Box): Configurações → Data e hora → **Data e hora automáticas: ligado** e
  **Fuso horário: Brasília (GMT-3)** ou o do seu estado.

### 1.3 Linha de base do launcher de fábrica (`com.droidlogic.mboxlauncher`)
| Métrica | Valor |
|---|---|
| Memória (PSS) | 27,1 MB |
| Quadros com engasgo | 11,48% (56 de 488) |
| Percentil 95 / 99 do quadro | 20 ms / 24 ms |
| Views | 70 |

### 1.4 Tempo de abertura (`am start -W`, aparelho já otimizado, apps possivelmente em cache)
| App | Resultado |
|---|---|
| YouTube (TV) | 2,9 s |
| Netflix | 2,2 s até a primeira tela (o app travou — ANR — às 16:25 no uso manual) |
| Globoplay | > 10 s (tempo esgotado) |
| Chrome 55 | > 13,7 s (tempo esgotado) |

### 1.5 Identificadores verificados no aparelho
| Uso | Componente |
|---|---|
| YouTube | `com.google.android.youtube.tv/com.google.android.apps.youtube.tv.cobalt.activity.ShellActivity` |
| Netflix | `com.netflix.mediaclient/.ui.launch.UIWebViewActivity` |
| Globoplay | `com.globo.globotv/.splashmobile.SplashActivity` |
| Navegador (Google) | `com.android.chrome/com.google.android.apps.chrome.Main`; alternativa `acr.browser.barebones/acr.browser.lightning.activity.MainActivity` |
| Play Store | `com.android.vending/.AssetBrowserActivity` |

Não existe navegador padrão definido (`VIEW https` abre o seletor). O MXQ OS abrirá o navegador
escolhido explicitamente, com `https://www.google.com`.

### 1.6 Atalhos de configuração que existem no aparelho
| Atalho MXQ OS | Destino verificado |
|---|---|
| Configurações gerais | `com.android.tv.settings/.MainSettings` |
| Rede / Wi-Fi | `com.android.tv.settings/.connectivity.NetworkActivity` |
| Som | `com.android.tv.settings/.device.sound.SoundActivity` |
| Tela / resolução | `android.settings.DISPLAY_SETTINGS` → `com.android.settings/.Settings$DisplaySettingsActivity` |
| Data e hora | `android.settings.DATE_SETTINGS` |
| Aplicativos | `com.android.tv.settings/.device.apps.AppsActivity` |
| Sobre o aparelho | `com.android.tv.settings/.about.AboutActivity` |
| Teclado | `com.android.tv.settings/.system.KeyboardActivity` |
| Opções de programador | `com.android.tv.settings/.system.development.DevelopmentActivity` |
Inexistentes neste firmware: `INTERNAL_STORAGE_SETTINGS`, `HOME_SETTINGS` (abrem o seletor).

### 1.7 Controle remoto (`110b0030_pwm.kl`)
Setas, OK (`DPAD_CENTER`), BACK, HOME, MENU, SETTINGS, SEARCH, volume/mudo, mídia
(play/pause, stop, avançar, voltar, anterior, próximo), números 0–9, PAGE_UP/DOWN, F1–F4 e
`TV_KEYMOUSE_MODE_SWITCH` (modo mouse). Repetição de tecla: atraso 500 ms, intervalo 50 ms.

### 1.8 Outros
- Tela 1280×720 a 160 dpi (1 dp = 1 px). Formato 24 h. Teclado: LatinIME.
- Fontes disponíveis: família Roboto completa (Thin a Black, Condensed) — sem embutir fontes no APK.

## 2. Decisões de arquitetura

| Decisão | Escolha | Motivo |
|---|---|---|
| Linguagem | Kotlin | Pedido do projeto; sem custo de desempenho em relação a Java |
| UI | **Views nativas do Android** (sem Jetpack Compose, sem Leanback, sem AppCompat) | Compose e Leanback aumentam memória e tempo de abertura; num aparelho com ~1 GB e Mali-400 isso pesa. Views simples permitem controle fino de foco e de desenho |
| Dependências | Apenas a biblioteca padrão do Kotlin | Menos memória, APK menor, menos risco |
| minSdk / targetSdk | 25 / 25 | Aparelho é Android 7.1.2 (API 25); evita comportamentos de versões que o aparelho não tem |
| ABI | Sem código nativo | Roda no ARMv7 de 32 bits sem builds separados |
| Estrutura | 1 Activity (HOME) + telas como Views trocadas | Evita custo de abrir Activities; foco previsível |
| Relógio | `ACTION_TIME_TICK` (1 evento por minuto) | Sem timers; custo praticamente zero |
| Rede | `ConnectivityManager.registerDefaultNetworkCallback` (API 24+) | Oficial; sem varredura. Nome da rede Wi-Fi não será exibido (exige Localização ligada; o aparelho usa cabo) |
| Lista de apps | `PackageManager` com `LAUNCHER` + `LEANBACK_LAUNCHER`, em thread de fundo | Mostra apenas apps abríveis; nada fica rodando depois |
| Ícones | Carregados fora da thread principal; cache LRU de ~4 MB; reduzidos ao tamanho exibido | Evita engasgos e excesso de memória |
| Visual | Fundo sólido escuro, cards com cantos arredondados, foco por escala 1,0→1,08 + borda clara, 150 ms | Barato para a GPU (sem blur, sem transparências empilhadas, sem sombras dinâmicas) |
| Launcher padrão | Categorias `HOME` + `DEFAULT`; o Android pergunta qual usar | Mecanismo oficial; o launcher de fábrica permanece instalado e pode ser escolhido de volta |

## 3. Metas de desempenho (comparadas à linha de base medida)
| Métrica | Fábrica (medido) | Meta MXQ OS |
|---|---|---|
| Memória do launcher (PSS) | 27,1 MB | ≤ 18 MB |
| Quadros com engasgo | 11,5% | ≤ 5% |
| Percentil 95 do quadro | 20 ms | ≤ 16 ms |
| Abrir a tela inicial (frio) | não medido | ≤ 1,5 s |
As metas serão verificadas com as mesmas medições (`dumpsys meminfo`/`gfxinfo`). Não são promessas.

## 4. O que o launcher não resolve
Netflix e Globoplay continuam limitados por RAM (~1 GB), eMMC lento, Widevine L3 e aparelho não
certificado. O launcher reduz o consumo de fundo e melhora a navegação, mas não muda esses limites.

## 5. Compilação
O ambiente de desenvolvimento atual não alcança `dl.google.com` (Android SDK), então o APK não
pode ser compilado aqui. Opção proposta para a Fase 15: compilação automática no GitHub Actions,
publicando o APK no repositório para download direto.
