#!/usr/bin/env sh
# ==========================================================================
# MXQ OS — FASE 1 — Coleta de diagnóstico (Linux / macOS)
# Uso:  ./coletar.sh 192.168.0.50     (IP da TV Box, ADB por rede)
#       ./coletar.sh                  (se já conectado via USB/ADB)
# O script executado no aparelho é SOMENTE LEITURA.
# ==========================================================================
set -e
cd "$(dirname "$0")"

if ! command -v adb >/dev/null 2>&1; then
    echo "[ERRO] adb não encontrado. Instale o 'SDK Platform-Tools' oficial do Google."
    exit 1
fi

if [ -n "$1" ]; then
    echo "Conectando em $1:5555 ..."
    adb connect "$1:5555"
fi

echo
adb devices
echo "Se aparecer 'unauthorized', aceite a autorização de depuração na TV e rode de novo."
echo

adb push mxq_diag.sh /data/local/tmp/mxq_diag.sh
echo "Coletando (pode levar 1-2 minutos)..."
adb shell sh /data/local/tmp/mxq_diag.sh > relatorio_mxq.txt 2>&1 || true
adb shell rm /data/local/tmp/mxq_diag.sh || true

echo
echo "Pronto. Relatório salvo em: $(pwd)/relatorio_mxq.txt"
