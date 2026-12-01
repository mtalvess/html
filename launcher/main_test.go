package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"
)

func TestHeadersAndHostCheck(t *testing.T) {
	root := fstest.MapFS{"index.html": {Data: []byte("<html>ok</html>")}, "wasm/x.wasm": {Data: []byte{0, 'a', 's', 'm'}}, "assets/a.js": {Data: []byte("1")}}
	h := newHandler(root, &liveness{})

	req := httptest.NewRequest("GET", "http://127.0.0.1:47615/", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != 200 {
		t.Fatalf("status %d", rec.Code)
	}
	if !strings.Contains(rec.Header().Get("Content-Security-Policy"), "connect-src 'self'") {
		t.Fatal("CSP ausente")
	}

	req = httptest.NewRequest("GET", "http://127.0.0.1:47615/wasm/x.wasm", nil)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if ct := rec.Header().Get("Content-Type"); ct != "application/wasm" {
		t.Fatalf("content-type wasm = %q", ct)
	}

	for _, c := range []struct{ path, want string }{{"/", "text/html; charset=utf-8"}, {"/assets/a.js", "text/javascript; charset=utf-8"}} {
		req = httptest.NewRequest("GET", "http://127.0.0.1:47615"+c.path, nil)
		rec = httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if ct := rec.Header().Get("Content-Type"); ct != c.want {
			t.Fatalf("%s: content-type = %q", c.path, ct)
		}
	}

	req = httptest.NewRequest("GET", "http://evil.example:47615/", nil)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("host externo deveria ser bloqueado, veio %d", rec.Code)
	}

	req = httptest.NewRequest("GET", "http://localhost:47615/__ping", nil)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	b, _ := io.ReadAll(rec.Body)
	if string(b) != appID {
		t.Fatalf("ping = %q", b)
	}
}

func TestLiveness(t *testing.T) {
	start := time.Now()
	l := &liveness{}
	if l.shouldExit(start, start.Add(time.Minute)) {
		t.Fatal("não deve sair antes do primeiro sinal")
	}
	if !l.shouldExit(start, start.Add(11*time.Minute)) {
		t.Fatal("deve sair se nenhum navegador conectar")
	}
	l.beat()
	if l.shouldExit(start, time.Now().Add(10*time.Second)) {
		t.Fatal("sinal recente: não deve sair")
	}
	if !l.shouldExit(start, time.Now().Add(31*time.Second)) {
		t.Fatal("sem sinal por 30 s: deve sair")
	}
	l.goodbye()
	if !l.shouldExit(start, time.Now().Add(9*time.Second)) {
		t.Fatal("após adeus + 8 s: deve sair")
	}
}
