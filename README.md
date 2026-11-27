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
| 3–20 | Launcher, testes, firmware | Não iniciadas |

## Estrutura

- `diagnostico/` — script de diagnóstico somente leitura e wrappers de coleta via ADB
- `docs/` — documentação de cada fase

Comece por [`docs/FASE-01-diagnostico.md`](docs/FASE-01-diagnostico.md).
