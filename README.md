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
| 4 | Design | Aprovado (prévia navegável) |
| 5 | Tela inicial | Implementada (v0.2.0) — aguardando teste no aparelho |
| 6–20 | Apps, navegador, configurações, testes, firmware | Não iniciadas |

## Estrutura

- `diagnostico/` — scripts de diagnóstico, otimização e coleta via ADB
- `exe/` e `dist/` — executáveis Windows que rodam esses scripts
- `mxq-os/` — projeto Android do launcher (Kotlin, API 25, sem dependências)
- `.github/workflows/` — compilação automática do APK
- `docs/` — documentação de cada fase

Comece por [`docs/FASE-01-diagnostico.md`](docs/FASE-01-diagnostico.md).

## Downloads (Windows)

- **Tudo em um clique**: https://raw.githubusercontent.com/mtalvess/html/ccr-33af1329-ujb634/dist/MXQ_Tudo.exe
- Instalar o MXQ OS: https://raw.githubusercontent.com/mtalvess/html/ccr-33af1329-ujb634/dist/MXQ_Instalar.exe
- Hora certa automática: https://raw.githubusercontent.com/mtalvess/html/ccr-33af1329-ujb634/dist/MXQ_Hora.exe
- Reparar Netflix/Globoplay: https://raw.githubusercontent.com/mtalvess/html/ccr-33af1329-ujb634/dist/MXQ_Reparar.exe
- Diagnóstico: https://raw.githubusercontent.com/mtalvess/html/ccr-33af1329-ujb634/dist/MXQ_Diagnostico.exe
- Otimização: https://raw.githubusercontent.com/mtalvess/html/ccr-33af1329-ujb634/dist/MXQ_Otimizar.exe
- Coleta para o launcher: https://raw.githubusercontent.com/mtalvess/html/ccr-33af1329-ujb634/dist/MXQ_Coleta.exe
- APK de teste: https://github.com/mtalvess/html/releases/download/mxq-os-teste/MXQ_OS.apk
