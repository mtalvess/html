package com.mxqos.launcher

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.drawable.Drawable
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.format.DateFormat
import android.view.KeyEvent
import android.view.View
import android.widget.ImageView
import android.widget.TextView
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Tela inicial do MXQ OS (Fase 5).
 *
 * Desempenho (metas em docs/FASE-02-arquitetura.md):
 *  - relógio atualizado por ACTION_TIME_TICK (1 evento/minuto), sem timers;
 *  - rede por callback oficial do ConnectivityManager, sem varredura;
 *  - ícones carregados em uma única thread de fundo; nada fica rodando com a tela fechada.
 */
class HomeActivity : Activity() {

    private val locale = Locale("pt", "BR")
    private val ui = Handler(Looper.getMainLooper())
    private var iconLoader: ExecutorService? = null

    private lateinit var clock: TextView
    private lateinit var date: TextView
    private lateinit var netDot: View
    private lateinit var netText: TextView
    private lateinit var firstCard: View
    private var lastFocused: View? = null

    private var connectivity: ConnectivityManager? = null
    private var netCallback: ConnectivityManager.NetworkCallback? = null

    private class CardSpec(val viewId: Int, val nameRes: Int, val hintRes: Int, val pkg: String?)

    private val cards = listOf(
        CardSpec(R.id.card_youtube, R.string.card_youtube, R.string.card_youtube_hint, Launch.PKG_YOUTUBE),
        CardSpec(R.id.card_globoplay, R.string.card_globoplay, R.string.card_globoplay_hint, Launch.PKG_GLOBOPLAY),
        CardSpec(R.id.card_netflix, R.string.card_netflix, R.string.card_netflix_hint, Launch.PKG_NETFLIX),
        CardSpec(R.id.card_google, R.string.card_google, R.string.card_google_hint, null),
    )

    private val timeReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) = updateClock()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_home)

        clock = findViewById(R.id.clock)
        date = findViewById(R.id.date)
        netDot = findViewById(R.id.net_dot)
        netText = findViewById(R.id.net_text)
        firstCard = findViewById(R.id.card_youtube)
        connectivity = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        registerReceiver(packageReceiver, IntentFilter().apply {
            addAction(Intent.ACTION_PACKAGE_ADDED)
            addAction(Intent.ACTION_PACKAGE_REMOVED)
            addAction(Intent.ACTION_PACKAGE_CHANGED)
            addAction(Intent.ACTION_PACKAGE_REPLACED)
            addDataScheme("package")
        })

        setupCards()
        setupChips()
        firstCard.requestFocus()
    }

    // ---------------------------------------------------------------- cards

    private fun setupCards() {
        for (spec in cards) {
            val card = findViewById<View>(spec.viewId)
            val label = getString(spec.nameRes)
            card.findViewById<TextView>(R.id.name).text = label
            card.findViewById<TextView>(R.id.hint).text = getString(spec.hintRes)
            card.contentDescription = label
            addFocusAnimation(card, 1.08f)
            card.setOnClickListener {
                if (spec.pkg == null) Launch.openGoogle(this) else Launch.openApp(this, spec.pkg, label)
            }
        }
    }

    /**
     * Ícones reais dos apps, carregados fora da thread principal.
     * Só recarrega quando algum app foi instalado, atualizado ou removido (PACKAGE_*),
     * e não a cada volta à tela inicial.
     */
    private var iconsDirty = true

    private val packageReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            iconsDirty = true
        }
    }

    private fun loadIcons() {
        if (!iconsDirty) return
        iconsDirty = false
        val executor = iconLoader ?: Executors.newSingleThreadExecutor().also { iconLoader = it }
        val pm = packageManager
        for (spec in cards) {
            val card = findViewById<View>(spec.viewId)
            executor.execute {
                val pkg = spec.pkg ?: Launch.BROWSERS.firstOrNull { Launch.isInstalled(this, it) }
                val installed = pkg != null && Launch.isInstalled(this, pkg)
                val icon: Drawable? = if (installed) {
                    try { pm.getApplicationIcon(pkg!!) } catch (e: Exception) { null }
                } else null
                ui.post {
                    if (isFinishing || isDestroyed) return@post
                    card.findViewById<ImageView>(R.id.icon)
                        .setImageDrawable(icon ?: getDrawable(R.drawable.ic_app_missing))
                    card.findViewById<TextView>(R.id.hint).text =
                        if (installed) getString(spec.hintRes) else getString(R.string.card_not_installed)
                }
            }
        }
    }

    // ---------------------------------------------------------------- atalhos

    private fun setupChips() {
        bindChip(R.id.chip_apps) { Launch.toast(this, getString(R.string.msg_apps_next_phase)) }
        bindChip(R.id.chip_mirror) { Launch.openMirror(this) }
        bindChip(R.id.chip_network) { Launch.openNetworkSettings(this) }
        bindChip(R.id.chip_sound) { Launch.openSoundSettings(this) }
        bindChip(R.id.chip_display) { Launch.openDisplaySettings(this) }
        bindChip(R.id.chip_settings) { Launch.openSystemSettings(this) }
    }

    private fun bindChip(id: Int, action: () -> Unit) {
        val chip = findViewById<View>(id)
        addFocusAnimation(chip, 1.06f)
        chip.setOnClickListener { action() }
    }

    private fun addFocusAnimation(v: View, scale: Float) {
        v.setOnFocusChangeListener { view, hasFocus ->
            if (hasFocus) lastFocused = view
            val s = if (hasFocus) scale else 1f
            view.animate().scaleX(s).scaleY(s).setDuration(FOCUS_ANIM_MS).start()
        }
    }

    // ---------------------------------------------------------------- relógio

    private fun updateClock() {
        val now = Date()
        val timePattern = if (DateFormat.is24HourFormat(this)) "HH:mm" else "h:mm"
        clock.text = SimpleDateFormat(timePattern, locale).format(now)
        date.text = SimpleDateFormat("EEEE, d 'de' MMMM", locale).format(now)
    }

    // ---------------------------------------------------------------- rede

    private fun startNetworkWatch() {
        val cm = connectivity ?: return
        showNetwork(cm.activeNetwork?.let { cm.getNetworkCapabilities(it) })
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                ui.post { showNetwork(caps) }
            }
            override fun onLost(network: Network) {
                ui.post { showNetwork(cm.activeNetwork?.let { cm.getNetworkCapabilities(it) }) }
            }
        }
        try {
            cm.registerDefaultNetworkCallback(cb)
            netCallback = cb
        } catch (e: RuntimeException) {
            netCallback = null
        }
    }

    private fun stopNetworkWatch() {
        val cm = connectivity ?: return
        netCallback?.let { try { cm.unregisterNetworkCallback(it) } catch (e: RuntimeException) { } }
        netCallback = null
    }

    private fun showNetwork(caps: NetworkCapabilities?) {
        val (textRes, dotRes) = when {
            caps == null || !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) ->
                R.string.net_off to R.drawable.dot_off
            !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) ->
                R.string.net_no_internet to R.drawable.dot_warn
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) ->
                R.string.net_ethernet to R.drawable.dot_ok
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ->
                R.string.net_wifi to R.drawable.dot_ok
            else -> R.string.net_other to R.drawable.dot_ok
        }
        netText.setText(textRes)
        netDot.setBackgroundResource(dotRes)
    }

    // ---------------------------------------------------------------- ciclo de vida

    override fun onStart() {
        super.onStart()
        startNetworkWatch()
    }

    override fun onResume() {
        super.onResume()
        updateClock()
        registerReceiver(timeReceiver, IntentFilter().apply {
            addAction(Intent.ACTION_TIME_TICK)
            addAction(Intent.ACTION_TIME_CHANGED)
            addAction(Intent.ACTION_TIMEZONE_CHANGED)
        })
        loadIcons()
        // Recuperação de foco: volta ao último item escolhido, ou ao primeiro card.
        (lastFocused ?: firstCard).requestFocus()
    }

    override fun onPause() {
        super.onPause()
        try { unregisterReceiver(timeReceiver) } catch (e: IllegalArgumentException) { }
    }

    override fun onStop() {
        super.onStop()
        stopNetworkWatch()
    }

    override fun onDestroy() {
        super.onDestroy()
        try { unregisterReceiver(packageReceiver) } catch (e: IllegalArgumentException) { }
        iconLoader?.shutdownNow()
        iconLoader = null
        ui.removeCallbacksAndMessages(null)
    }

    /** Botão Início pressionado já estando na tela inicial: volta o foco para o primeiro card. */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (Intent.ACTION_MAIN == intent.action && intent.hasCategory(Intent.CATEGORY_HOME)) {
            lastFocused = firstCard
            firstCard.requestFocus()
        }
    }

    /** Voltar e Menu na tela inicial não fazem nada (a tela inicial não fecha). */
    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        if (keyCode == KeyEvent.KEYCODE_BACK) return true
        return super.onKeyDown(keyCode, event)
    }

    @Deprecated("Tratado em onKeyDown; mantido para garantir que Voltar nunca feche a tela inicial.")
    override fun onBackPressed() {
        // Intencionalmente vazio.
    }

    private companion object {
        const val FOCUS_ANIM_MS = 150L
    }
}
