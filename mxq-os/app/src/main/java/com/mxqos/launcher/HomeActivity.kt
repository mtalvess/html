package com.mxqos.launcher

import android.app.Activity
import android.os.Bundle

/**
 * Tela inicial do MXQ OS.
 *
 * Fase 3: apenas a estrutura (abre e mostra a identidade).
 * A tela real (relógio, data, rede, cards e atalhos) é construída na Fase 5,
 * depois da aprovação do design (Fase 4).
 */
class HomeActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_home)
    }

    @Deprecated("Launcher: o botão Voltar na tela inicial não deve fechá-la.")
    override fun onBackPressed() {
        // Intencionalmente vazio: a tela inicial não fecha com Voltar.
    }
}
