package id.absenta.app

import android.Manifest
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.webkit.WebView
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging

@TauriPlugin
class AndroidPushPlugin(private val host: Activity) : Plugin(host) {
    private var web: WebView? = null
    private var pending: JSObject? = null
    private val requestPattern = Regex("^[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$")
    private val directTypes = setOf("app_update", "holiday_announcement")

    override fun load(webView: WebView) {
        web = webView
        capture(host.intent)
        if (Build.VERSION.SDK_INT >= 26) {
            val manager = host.getSystemService(NotificationManager::class.java)
            val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            val audioAttrs = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            val channel = NotificationChannel("absenta_alerts_v2", "Notifikasi Absenta", NotificationManager.IMPORTANCE_HIGH).apply {
                setSound(soundUri, audioAttrs)
                enableVibration(true)
                enableLights(true)
            }
            manager.createNotificationChannel(channel)
        }
    }

    private fun capture(intent: Intent?) {
        val type = intent?.getStringExtra("type") ?: ""
        val requestId = intent?.getStringExtra("request_id") ?: ""
        val validRequest = requestPattern.matches(requestId)
        if (!validRequest && type !in directTypes) return
        pending = JSObject().apply {
            put("request_id", if (validRequest) requestId else "")
            put("type", type)
        }
        intent?.removeExtra("request_id")
        intent?.removeExtra("type")
    }

    override fun onNewIntent(intent: Intent) {
        capture(intent)
        if (pending != null) {
            web?.post {
                web?.evaluateJavascript("window.dispatchEvent(new Event('absenta-android-intent'))", null)
            }
        }
    }

    @Command
    fun takeNotification(invoke: Invoke) {
        val response = JSObject()
        pending?.let { response.put("target", it) }
        pending = null
        invoke.resolve(response)
    }

    @Command
    fun token(invoke: Invoke) {
        if (FirebaseApp.getApps(host).isEmpty()) {
            invoke.resolve(JSObject())
            return
        }
        if (Build.VERSION.SDK_INT >= 33 &&
            host.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            val settings = host.getSharedPreferences("absenta_push", Activity.MODE_PRIVATE)
            if (!settings.getBoolean("asked_for_notifications", false)) {
                settings.edit().putBoolean("asked_for_notifications", true).apply()
                host.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 6040)
            }
            invoke.resolve(JSObject())
            return
        }
        FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
            if (!task.isSuccessful) {
                invoke.reject("Token Firebase belum tersedia.")
                return@addOnCompleteListener
            }
            invoke.resolve(JSObject().apply { put("token", task.result) })
        }
    }
}
