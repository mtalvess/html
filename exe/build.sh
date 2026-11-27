#!/usr/bin/env sh
# Gera dist/MXQ_Diagnostico.exe a partir dos scripts em diagnostico/.
set -e
cd "$(dirname "$0")"
rm -rf payload && mkdir payload
cp ../diagnostico/MXQ_AUTOMATICO.bat ../diagnostico/mxq_diag.sh ../diagnostico/mxq_achar_ip.ps1 payload/
[ -f go.mod ] || go mod init mxqdiag >/dev/null 2>&1
mkdir -p ../dist
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o ../dist/MXQ_Diagnostico.exe .
rm -rf payload
sha256sum ../dist/MXQ_Diagnostico.exe
