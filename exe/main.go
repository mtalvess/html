// MXQ OS - Diagnóstico automático (executável para Windows).
// Este programa apenas extrai os scripts embutidos (os mesmos da pasta
// diagnostico/ do repositório) para uma pasta ao lado do .exe e executa
// o .bat definido em batName. Toda a lógica está no .bat, que pode ser lido.
package main

import (
	"embed"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
)

//go:embed payload/*
var payload embed.FS

// Definidos na compilação (build.sh) com -ldflags -X.
var (
	batName = "MXQ_AUTOMATICO.bat"
	dirName = "MXQ_Diagnostico"
)

func main() {
	exe, err := os.Executable()
	if err != nil {
		fail(err)
	}
	dir := filepath.Join(filepath.Dir(exe), dirName)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		fail(err)
	}
	for _, name := range []string{"MXQ_AUTOMATICO.bat", "MXQ_OTIMIZAR.bat", "MXQ_COLETA.bat", "MXQ_INSTALAR.bat", "MXQ_HORA.bat", "MXQ_REPARAR.bat", "MXQ_TUDO.bat", "mxq_diag.sh", "mxq_coleta_fase2.sh", "mxq_achar_ip.ps1"} {
		data, err := payload.ReadFile("payload/" + name)
		if err != nil {
			fail(err)
		}
		if err := os.WriteFile(filepath.Join(dir, name), data, 0o644); err != nil {
			fail(err)
		}
	}
	cmd := exec.Command("cmd.exe", "/c", batName)
	cmd.Dir = dir
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	_ = cmd.Run()
}

func fail(err error) {
	fmt.Println("[ERRO]", err)
	fmt.Println("Aperte Enter para fechar.")
	fmt.Scanln()
	os.Exit(1)
}
