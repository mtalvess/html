package com.mxqos.launcher

import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.net.wifi.WifiManager
import android.provider.Settings
import android.widget.Toast

/**
 * Abertura de apps e telas do sistema com tratamento de falhas.
 * Pacotes e componentes verificados no aparelho real (docs/FASE-02-arquitetura.md, seções 1.5 e 1.6).
 */
object Launch {

    const val PKG_YOUTUBE = "com.google.android.youtube.tv"
    const val PKG_GLOBOPLAY = "com.globo.globotv"
    const val PKG_NETFLIX = "com.netflix.mediaclient"
    const val PKG_CHROME = "com.android.chrome"
    const val PKG_LIGHTNING = "acr.browser.barebones"
    private const val PKG_TV_SETTINGS = "com.android.tv.settings"
    private const val PKG_MIRROR = "com.rockchip.wfd"

    private const val GOOGLE_URL = "https://www.google.com"

    /**
     * Navegadores em ordem de preferência para o card Google.
     * Lightning primeiro: no aparelho, o Chrome 55 levou mais de 13 s para abrir (coleta Fase 2)
     * e mantém vários processos; o Lightning usa o mesmo motor (WebView) com bem menos peso.
     */
    val BROWSERS = listOf(PKG_LIGHTNING, PKG_CHROME)

    fun isInstalled(ctx: Context, pkg: String): Boolean =
        try {
            ctx.packageManager.getApplicationInfo(pkg, 0).enabled
        } catch (e: Exception) {
            false
        }

    /** Abre um app pelo pacote: primeiro a entrada de TV, depois a comum. */
    fun openApp(ctx: Context, pkg: String, label: String) {
        val pm = ctx.packageManager
        if (!isInstalled(ctx, pkg)) {
            toast(ctx, ctx.getString(R.string.msg_not_installed, label))
            return
        }
        val intent = pm.getLeanbackLaunchIntentForPackage(pkg) ?: pm.getLaunchIntentForPackage(pkg)
        if (intent == null || !start(ctx, intent)) {
            toast(ctx, ctx.getString(R.string.msg_cannot_open, label))
        }
    }

    /** Abre o google.com no primeiro navegador disponível; sem nenhum, usa o seletor do sistema. */
    fun openGoogle(ctx: Context) {
        val uri = Uri.parse(GOOGLE_URL)
        for (pkg in BROWSERS) {
            if (isInstalled(ctx, pkg) && start(ctx, Intent(Intent.ACTION_VIEW, uri).setPackage(pkg))) return
        }
        if (!start(ctx, Intent(Intent.ACTION_VIEW, uri))) {
            toast(ctx, ctx.getString(R.string.msg_no_browser))
        }
    }

    /**
     * Espelhamento (Miracast) pelo app de fábrica verificado no aparelho:
     * com.rockchip.wfd/.WifiDisplayActivity (coleta Fase 2). Precisa do Wi-Fi ligado (Wi-Fi Direct).
     */
    fun openMirror(ctx: Context) {
        val wifi = ctx.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
        if (wifi != null && !wifi.isWifiEnabled) {
            toast(ctx, ctx.getString(R.string.msg_mirror_wifi_off))
            openNetworkSettings(ctx)
            return
        }
        val intent = Intent().setComponent(ComponentName(PKG_MIRROR, "$PKG_MIRROR.WifiDisplayActivity"))
        if (isInstalled(ctx, PKG_MIRROR) && start(ctx, intent)) {
            toast(ctx, ctx.getString(R.string.msg_mirror_hint))
        } else {
            toast(ctx, ctx.getString(R.string.msg_mirror_missing))
        }
    }

    fun openNetworkSettings(ctx: Context) = openFirst(
        ctx,
        Intent().setComponent(ComponentName(PKG_TV_SETTINGS, "$PKG_TV_SETTINGS.connectivity.NetworkActivity")),
        Intent(Settings.ACTION_WIFI_SETTINGS),
        Intent(Settings.ACTION_SETTINGS),
    )

    fun openSoundSettings(ctx: Context) = openFirst(
        ctx,
        Intent().setComponent(ComponentName(PKG_TV_SETTINGS, "$PKG_TV_SETTINGS.device.sound.SoundActivity")),
        Intent(Settings.ACTION_SOUND_SETTINGS),
        Intent(Settings.ACTION_SETTINGS),
    )

    fun openDisplaySettings(ctx: Context) = openFirst(
        ctx,
        Intent(Settings.ACTION_DISPLAY_SETTINGS),
        Intent(Settings.ACTION_SETTINGS),
    )

    fun openSystemSettings(ctx: Context) = openFirst(
        ctx,
        Intent().setComponent(ComponentName(PKG_TV_SETTINGS, "$PKG_TV_SETTINGS.MainSettings")),
        Intent(Settings.ACTION_SETTINGS),
    )

    private fun openFirst(ctx: Context, vararg intents: Intent) {
        for (i in intents) if (start(ctx, i)) return
        toast(ctx, ctx.getString(R.string.msg_cannot_open, ctx.getString(R.string.chip_settings)))
    }

    private fun start(ctx: Context, intent: Intent): Boolean =
        try {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            ctx.startActivity(intent)
            true
        } catch (e: ActivityNotFoundException) {
            false
        } catch (e: SecurityException) {
            false
        }

    fun toast(ctx: Context, msg: String) = Toast.makeText(ctx, msg, Toast.LENGTH_LONG).show()
}
