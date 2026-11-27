# MXQ OS

Interface personalizada para a TV Box **MXQ Pro 5G 4K**, desenvolvida por fases.

- Etapa 1: launcher Android nativo (Kotlin), leve e navegável pelo controle remoto.
- Etapa 2: investigar a viabilidade de firmware próprio, **somente** após identificação
  exata do hardware, backup verificado e método de recuperação comprovado.

## Andamento

| Fase | Descrição | Status |
|---|---|---|
| 1 | Diagnóstico real do aparelho | Coleta feita — resultado em `docs/FASE-01-resultado.md` |
| 2 | Arquitetura técnica | Proposta em `docs/FASE-02-arquitetura.md` — aguardando confirmação |
| 3 | Estrutura do projeto | Concluída — `mxq-os/` compila no GitHub Actions (APK debug de ~770 KB) |
| 4 | Design | Prévia navegável publicada — aguardando aprovação |
| 5–20 | Launcher, testes, firmware | Não iniciadas |

## Estrutura

- `diagnostico/` — scripts de diagnóstico, otimização e coleta via ADB
- `exe/` e `dist/` — executáveis Windows que rodam esses scripts
- `mxq-os/` — projeto Android do launcher (Kotlin, API 25, sem dependências)
- `.github/workflows/` — compilação automática do APK
- `docs/` — documentação de cada fase

Comece por [`docs/FASE-01-diagnostico.md`](docs/FASE-01-diagnostico.md).
