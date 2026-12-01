// Lançador do Face Transform Studio.
//
// Um único executável que embute o aplicativo web, os modelos e o runtime WASM,
// serve tudo apenas em 127.0.0.1 com cabeçalhos de segurança e abre o navegador.
// Encerra sozinho quando a janela do app é fechada (sinal de vida a cada 5 s).
package main

import (
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"mime"
	"net"
	"net/http"
	"os"
	"path"
	"strings"
	"sync"
	"time"
)

//go:embed all:web
var webFS embed.FS

const (
	preferredPort = 47615 // porta fixa: mantém as preferências salvas no navegador entre execuções
	appID         = "face-transform-studio"
	csp           = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob: mediastream:; connect-src 'self'; worker-src 'self' blob:; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'"
)

type liveness struct {
	mu       sync.Mutex
	last     time.Time
	everSeen bool
	bye      time.Time
}

func (l *liveness) beat() {
	l.mu.Lock()
	l.last = time.Now()
	l.everSeen = true
	l.bye = time.Time{}
	l.mu.Unlock()
}

func (l *liveness) goodbye() {
	l.mu.Lock()
	l.bye = time.Now()
	l.mu.Unlock()
}

// shouldExit decide se o servidor pode encerrar: aba fechada (adeus + 8 s sem novo sinal),
// sinal perdido por 30 s, ou nenhum navegador conectou em 10 minutos.
func (l *liveness) shouldExit(start time.Time, now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	if !l.everSeen {
		return now.Sub(start) > 10*time.Minute
	}
	if !l.bye.IsZero() && now.Sub(l.bye) > 8*time.Second && l.last.Before(l.bye) {
		return true
	}
	return now.Sub(l.last) > 30*time.Second
}

func newHandler(root fs.FS, live *liveness) http.Handler {
	_ = mime.AddExtensionType(".wasm", "application/wasm")
	_ = mime.AddExtensionType(".task", "application/octet-stream")
	_ = mime.AddExtensionType(".tflite", "application/octet-stream")
	_ = mime.AddExtensionType(".json", "application/json")
	files := http.FileServer(http.FS(root))
	mux := http.NewServeMux()
	mux.HandleFunc("/__heartbeat", func(w http.ResponseWriter, r *http.Request) {
		live.beat()
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("/__bye", func(w http.ResponseWriter, r *http.Request) {
		live.goodbye()
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("/__ping", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/plain")
		_, _ = w.Write([]byte(appID))
	})
	mux.Handle("/", fixedTypes(files))
	return securityHeaders(mux)
}

// No Windows o pacote mime lê os tipos do Registro, que outros programas podem alterar
// (ex.: .js como "text/plain"). Com "nosniff" o navegador recusaria o arquivo e a IA não
// carregaria. Por isso os tipos usados pelo app são fixados aqui, sem depender do sistema.
var contentTypes = map[string]string{
	".html":   "text/html; charset=utf-8",
	".js":     "text/javascript; charset=utf-8",
	".mjs":    "text/javascript; charset=utf-8",
	".css":    "text/css; charset=utf-8",
	".json":   "application/json",
	".wasm":   "application/wasm",
	".task":   "application/octet-stream",
	".tflite": "application/octet-stream",
	".svg":    "image/svg+xml",
	".png":    "image/png",
	".ico":    "image/x-icon",
}

func fixedTypes(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := r.URL.Path
		if strings.HasSuffix(p, "/") {
			p += "index.html"
		}
		if ct, ok := contentTypes[strings.ToLower(path.Ext(p))]; ok {
			w.Header().Set("Content-Type", ct)
		}
		next.ServeHTTP(w, r)
	})
}

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Bloqueia acesso por outro nome de host (proteção contra DNS rebinding).
		host := r.Host
		if h, _, err := net.SplitHostPort(host); err == nil {
			host = h
		}
		if host != "127.0.0.1" && host != "localhost" {
			http.Error(w, "acesso permitido somente a partir deste computador", http.StatusForbidden)
			return
		}
		h := w.Header()
		h.Set("Content-Security-Policy", csp)
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Permissions-Policy", "camera=(self), microphone=(), geolocation=(), payment=(), usb=()")
		h.Set("Cross-Origin-Opener-Policy", "same-origin")
		h.Set("X-Frame-Options", "DENY")
		if strings.HasPrefix(r.URL.Path, "/assets/") || strings.HasPrefix(r.URL.Path, "/models/") || strings.HasPrefix(r.URL.Path, "/wasm/") {
			h.Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			h.Set("Cache-Control", "no-cache")
		}
		next.ServeHTTP(w, r)
	})
}

// alreadyRunning verifica se outra cópia do app já está servindo na porta preferida.
func alreadyRunning(port int) bool {
	c := http.Client{Timeout: 800 * time.Millisecond}
	resp, err := c.Get(fmt.Sprintf("http://127.0.0.1:%d/__ping", port))
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	buf := make([]byte, 64)
	n, _ := resp.Body.Read(buf)
	return string(buf[:n]) == appID
}

func listen() (net.Listener, int, error) {
	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", preferredPort))
	if err == nil {
		return ln, preferredPort, nil
	}
	ln, err2 := net.Listen("tcp", "127.0.0.1:0")
	if err2 != nil {
		return nil, 0, errors.Join(err, err2)
	}
	return ln, ln.Addr().(*net.TCPAddr).Port, nil
}

func main() {
	noBrowser := len(os.Args) > 1 && os.Args[1] == "--sem-navegador"
	if alreadyRunning(preferredPort) {
		openApp(fmt.Sprintf("http://127.0.0.1:%d/", preferredPort))
		return
	}
	root, err := fs.Sub(webFS, "web")
	if err != nil {
		fatal("Arquivos do aplicativo ausentes no executável: " + err.Error())
	}
	ln, port, err := listen()
	if err != nil {
		fatal("Não foi possível abrir o servidor local: " + err.Error())
	}
	url := fmt.Sprintf("http://127.0.0.1:%d/", port)
	live := &liveness{}
	srv := &http.Server{Handler: newHandler(root, live), ReadHeaderTimeout: 10 * time.Second}
	go func() {
		if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			fatal("Servidor local parou: " + err.Error())
		}
	}()
	fmt.Println("Face Transform Studio rodando em", url)
	fmt.Println("Tudo é processado neste computador. Feche a janela do app para encerrar.")
	if !noBrowser {
		openApp(url)
	}
	start := time.Now()
	for range time.Tick(2 * time.Second) {
		if live.shouldExit(start, time.Now()) {
			_ = srv.Close()
			return
		}
	}
}
