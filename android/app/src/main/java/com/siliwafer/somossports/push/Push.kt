package com.siliwafer.somossports.push

import com.siliwafer.somossports.ui.tr

import android.Manifest
import android.annotation.SuppressLint
import android.provider.Settings
import com.siliwafer.somossports.BuildConfig
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.siliwafer.somossports.MainActivity
import com.siliwafer.somossports.R
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume

/**
 * Push notifications through Firebase Cloud Messaging. The server sends
 * data-only messages ({title, body, kind, eventId?, channelId?}) and the app
 * builds the notification itself, so it can pick the channel and the screen
 * a tap opens.
 */
object Push {
    const val EXTRA_EVENT_ID = "somossports.eventId"
    const val EXTRA_CHANNEL_ID = "somossports.channelId"
    const val EXTRA_PATH = "somossports.path"
    private const val CHANNEL_SCHEDULE = "schedule"
    private const val CHANNEL_CHAT = "chat"

    /** False when the app was built without google-services.json. */
    fun firebase(context: Context) = FirebaseApp.getApps(context).isNotEmpty()

    /**
     * Whether this build can receive pushes: through Firebase, or in debug builds without it,
     * through the development server's local delivery (see DevPushReceiver in src/debug).
     */
    fun available(context: Context) = firebase(context) || BuildConfig.DEBUG

    fun canNotify(context: Context) =
        Build.VERSION.SDK_INT < 33 ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    /** This install's FCM token, or null without Firebase or when offline. */
    @SuppressLint("HardwareIds")
    suspend fun token(context: Context): String? {
        if (!firebase(context)) {
            // The development server delivers "dev:" tokens to the emulator over adb.
            return if (BuildConfig.DEBUG) "dev:android-" + Settings.Secure.getString(context.contentResolver, Settings.Secure.ANDROID_ID) else null
        }
        return suspendCancellableCoroutine { cont ->
            FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
                cont.resume(if (task.isSuccessful) task.result else null)
            }
        }
    }

    fun createChannels(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannels(
            listOf(
                NotificationChannel(CHANNEL_SCHEDULE, tr("Schedule changes"), NotificationManager.IMPORTANCE_HIGH).apply {
                    description = tr("New events, time and place changes, cancellations and weather alerts")
                },
                NotificationChannel(CHANNEL_CHAT, tr("Chat messages"), NotificationManager.IMPORTANCE_DEFAULT).apply {
                    description = tr("Team chat, announcements and direct messages")
                },
            ),
        )
    }

    fun show(context: Context, data: Map<String, String>) {
        if (!canNotify(context)) return
        val title = data["title"] ?: return
        val eventId = data["eventId"]
        val channelId = data["channelId"]
        val path = data["path"]
        val chat = data["kind"] == "chat"
        val tap = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            eventId?.let { putExtra(EXTRA_EVENT_ID, it) }
            channelId?.let { putExtra(EXTRA_CHANNEL_ID, it) }
            path?.let { putExtra(EXTRA_PATH, it) }
        }
        // One notification per conversation or event: a newer one replaces the older.
        val key = channelId ?: eventId ?: path ?: title
        val pending = PendingIntent.getActivity(context, key.hashCode(), tap, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val notification = NotificationCompat.Builder(context, if (chat) CHANNEL_CHAT else CHANNEL_SCHEDULE)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title)
            .setContentText(data["body"])
            .setStyle(NotificationCompat.BigTextStyle().bigText(data["body"]))
            .setCategory(if (chat) NotificationCompat.CATEGORY_MESSAGE else NotificationCompat.CATEGORY_EVENT)
            .setAutoCancel(true)
            .setContentIntent(pending)
            .build()
        try {
            NotificationManagerCompat.from(context).notify(key.hashCode(), notification)
        } catch (_: SecurityException) {
            // Permission revoked between the check and here.
        }
    }
}
