# MXQ OS — FASE 5: Tela inicial (v0.2.0)

**Status:** instalada no aparelho real em 2026-11-27 · teste do usuário: YouTube e Google abrem;
Netflix mostra erro -121; Globoplay fecha.

## Medição no aparelho (arquivo `sistema.txt` do MXQ_Reparar, 17:09)
| Métrica | Fábrica (`mboxlauncher`) | MXQ OS 0.2.0 | Meta |
|---|---|---|---|
| Memória (PSS) | 27,1 MB (ativo) / 16,1 MB (em cache) | **7,0 MB** (em primeiro plano) | ≤ 18 MB ✅ |
| Quadros com engasgo | 11,5% | ainda não medido (`MXQ_Instalar` → opção 3) | ≤ 5% |

## Hora (corrigida com o MXQ_Hora)
`America/Recife`, hora automática ligada, diferença para o notebook: 6 s.
O fuso `America/Sao_Paulo` não é usado porque o tzdata do aparelho (Android 7.1, 2017) ainda aplica
o horário de verão extinto em 2019.

## Netflix — erro -121 com a hora certa
A ajuda da Netflix associa o -121 a rede, dados salvos do app e data/hora. Com a hora certa, os
fatores restantes são: app 4.16.1 (2017); versão atual exige Android 9+ (aparelho: 7.1); build
`test-keys` com `su` (Netflix avisa que aparelhos modificados/não certificados podem não funcionar).
Limpeza de dados aplicada pelo MXQ_Reparar; log da Netflix ainda não recebido.

## Globoplay — "tela preta e reinicia"
Não é falha do app: é lentidão. Log de 17:09–17:11:
- `SplashActivity` exibida em **40 s**; `TutorialActivity` 8,6 s; `AccountChooserActivity` **29,6 s**;
- ANR na escolha de conta; CPU do processo Globoplay: **113%** (99% user) — o app sozinho satura o
  processador (Cortex-A7 1,2 GHz); Play Store não estava ativa;
- `Killing ... user request after error`: o diálogo "não está respondendo" foi fechado com OK,
  o que encerra o app e o reinicia.
Mitigação possível: escolher **"Aguardar"** no diálogo; desativar processos de fábrica restantes
(`com.rockchip.devicetest`, `com.DeviceTest`, `com.example.txczdevicetest`, `com.adups.fota`,
adicionados ao MXQ_Otimizar) e reiniciar para encerrar `com.cghs.stresstest` (processo persistente,
desativado mas ainda em execução desde o boot). O limite de desempenho do aparelho permanece.

## MXQ_Tudo (2026-11-27, 17:50) — modo extra leve + pré-compilação (`cmd package compile -m speed`)
| Medição (`am start -W`, logo após reiniciar) | Antes (coleta Fase 2) | Depois |
|---|---|---|
| YouTube | 2,9 s | **1,1 s** |
| Netflix (1ª tela) | 2,2 s | 3,1 s |
| Globoplay | > 10 s (timeout) | > 10 s (timeout) |
| Navegador do card Google | Chrome > 13,7 s | Lightning: WaitTime 6,6 s |
| RAM usada (`dumpsys meminfo` Used) | 508 MB | **310 MB** |
| MXQ OS (PSS) | — | 7,8 MB |

- Compilação `speed`: sucesso em YouTube, Netflix, Lightning, Chrome e MXQ OS; **falha em Globoplay**
  ("could not be compiled"), provavelmente pelo tamanho do app com pouca RAM — hipótese a confirmar.
  O MXQ_Tudo passou a fechar o app antes e tentar `speed` → `speed-profile` → `space`, gravando o
  log do dex2oat em caso de falha.
- `com.cghs.stresstest` continua em execução mesmo desativado e após reiniciar (app persistente do
  sistema); consumo pequeno (2,7 MB). Sem root não é possível pará-lo.
