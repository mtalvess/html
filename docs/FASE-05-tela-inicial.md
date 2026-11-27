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
