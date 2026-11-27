#!/usr/bin/env sh
# Gera dist/MXQ_Diagnostico.exe e dist/MXQ_Otimizar.exe a partir de diagnostico/.
set -e
cd "$(dirname "$0")"
rm -rf payload && mkdir payload
cp ../diagnostico/MXQ_AUTOMATICO.bat ../diagnostico/MXQ_OTIMIZAR.bat ../diagnostico/MXQ_COLETA.bat ../diagnostico/MXQ_INSTALAR.bat ../diagnostico/MXQ_HORA.bat ../diagnostico/MXQ_REPARAR.bat ../diagnostico/MXQ_TUDO.bat ../diagnostico/mxq_diag.sh ../diagnostico/mxq_coleta_fase2.sh ../diagnostico/mxq_achar_ip.ps1 payload/
[ -f go.mod ] || go mod init mxqdiag >/dev/null 2>&1
mkdir -p ../dist
build() {
  GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath \
    -ldflags "-s -w -X main.batName=$2 -X main.dirName=MXQ_Diagnostico" -o "../dist/$1" .
}
build MXQ_Diagnostico.exe MXQ_AUTOMATICO.bat
build MXQ_Otimizar.exe MXQ_OTIMIZAR.bat
build MXQ_Coleta.exe MXQ_COLETA.bat
build MXQ_Instalar.exe MXQ_INSTALAR.bat
build MXQ_Hora.exe MXQ_HORA.bat
build MXQ_Reparar.exe MXQ_REPARAR.bat
build MXQ_Tudo.exe MXQ_TUDO.bat
rm -rf payload
sha256sum ../dist/*.exe
