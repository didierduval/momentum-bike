// The live notification (ARCHITECTURE §11.5, 3.9.0). While a ride, an outdoor walk, run or ride, a workout or a session
// is live, the page asks for LiveService: a foreground service that keeps Momentum running with the screen off or the
// app in the background (Android freezes a background app within seconds otherwise), holding a partial wake lock (the
// processor sleeps with the screen off otherwise). The page goes on recording as with the screen on; the service only
// keeps it alive. A ride also keeps the page "shown" for the WebView (AppWebView.keepShown), so its clock, its steps,
// the bike's resistance and the voice keep their pace. The notification says what the page sends — the activity and
// its time, the live values, Pause or Resume and End, in the rider's language. Pause and Resume act from the
// notification at once (the event live.action); End opens the app, where the page pauses and offers Finish.
package io.github.didierduval.momentum

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import org.json.JSONObject

private const val LIVE_CHANNEL = "live"
private const val LIVE_ID = 2                       // the alert notification is 1 (Platform.kt)
private const val WAKE_MAX_MS = 12 * 3600 * 1000L   // a safety net: the page stops the service long before

/** What the notification says, in the page's words. */
data class LiveNotice(
    val title: String, val text: String, val paused: Boolean, val pausable: Boolean,
    val pause: String, val resume: String, val end: String,
    val bluetooth: Boolean, val gps: Boolean,
) {
    companion object {
        fun from(a: JSONObject) = LiveNotice(
            title = a.optString("title"), text = a.optString("text"), paused = a.optBoolean("paused"),
            pausable = a.optBoolean("pausable", true),
            pause = a.optString("pause").ifBlank { "Pause" }, resume = a.optString("resume").ifBlank { "Resume" },
            end = a.optString("end").ifBlank { "End" },
            bluetooth = a.optBoolean("bluetooth"), gps = a.optBoolean("gps"),
        )
    }
}

/** The bridge's live.* operations (NativeBridge), and what the service and the notification share. */
class Live(private val activity: MainActivity, private val bridge: NativeBridge) {

    fun handle(op: String, args: JSONObject, call: Call) {
        when (op) {
            "live.show" -> call.ok(JSONObject().put("running", show(LiveNotice.from(args), args.optBoolean("keepShown"))))
            "live.stop" -> { reset(); call.ok() }
            else -> call.fail("NotSupportedError", "Unknown operation $op")
        }
    }

    /** Start the service, or say the new words; false when Android does not let it run (see §11.5). */
    private fun show(notice: LiveNotice, keepShown: Boolean): Boolean {
        owner = this
        current = notice
        asked = notice
        activity.keepPageShown(keepShown)
        if (requested) {
            LiveService.instance?.retype()
            post(activity, notice)
            return true
        }
        return start()
    }

    /**
     * Ask Android for the service. Only while Momentum is on screen: Android refuses a foreground service to an app in
     * the background (a ride that started there, by pedalling, gets it as soon as the app is opened: onShown).
     */
    private fun start(): Boolean {
        val notice = current ?: return false
        if (!activity.shown) return false
        if (Build.VERSION.SDK_INT >= 34 && types(activity, notice) == 0) {
            Log.w(MainActivity.TAG, "No permission for a foreground service type: the screen must stay on")
            return false
        }
        bridge.platform.askNotifyOnce()
        return try {
            activity.startForegroundService(Intent(activity, LiveService::class.java))
            requested = true
            true
        } catch (e: IllegalStateException) {   // ForegroundServiceStartNotAllowedException: in the background after all
            Log.w(MainActivity.TAG, "The live service may not start now: ${e.message}")
            false
        }
    }

    /**
     * Momentum came on screen: something live without its service gets it now, before the page's next tick. 1.4.0
     * (3.15): the page hears live.shown either way, since a ride keeps it "shown" and it cannot see this itself; its
     * alerts then also post their notification while Momentum is off screen (js/native/live.js, §11.5).
     */
    fun onShown() {
        if (current != null && !requested) start()
        bridge.emit("live.shown", JSONObject().put("shown", true))
    }

    /** Momentum went off screen (the screen off, another app in front): the page hears it (live.shown). */
    fun onHidden() {
        bridge.emit("live.shown", JSONObject().put("shown", false))
    }

    /** Nothing live any more (live.stop, a new page, the app closing): the service goes, the page may be hidden. */
    fun reset() {
        current = null
        activity.keepPageShown(false)
        val service = LiveService.instance
        if (service != null && service.foreground) service.finish()
        // a service asked for but not yet started stops itself as it starts (it must go foreground first)
        manager(activity).cancel(LIVE_ID)
    }

    companion object {
        const val ACTION_PAUSE = "io.github.didierduval.momentum.live.PAUSE"
        const val ACTION_RESUME = "io.github.didierduval.momentum.live.RESUME"
        const val ACTION_END = "io.github.didierduval.momentum.live.END"

        /** What the notification says now; null once nothing is live. */
        @Volatile var current: LiveNotice? = null
            private set

        /** The last words shown: a service that starts after the activity ended still goes foreground with the types
         *  checked for them (stopping it before startForeground() would end the app). */
        @Volatile var asked: LiveNotice? = null
            private set

        /** startForegroundService was called and the service has not gone yet. */
        @Volatile var requested = false

        private var owner: Live? = null

        /** A button of the notification: to the page that said hello last. */
        fun fromNotification(action: String) = onMain {
            owner?.bridge?.emit("live.action", JSONObject().put("action", action))
        }

        private fun manager(ctx: Context) = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        fun post(ctx: Context, notice: LiveNotice) {
            try {
                manager(ctx).notify(LIVE_ID, build(ctx, notice))
            } catch (e: Exception) {
                Log.w(MainActivity.TAG, "The live notification was not shown: ${e.message}")
            }
        }

        /**
         * The service's types: connectedDevice for the bike and the strap (Android 12+ wants the "Nearby devices"
         * permission granted), location for an outdoor activity's GPS. A workout with neither still runs as
         * connectedDevice when that permission is granted (Android checks the permission only). 0: none allowed.
         */
        fun types(ctx: Context, notice: LiveNotice?): Int {
            if (Build.VERSION.SDK_INT < 29) return 0
            val granted = { p: String -> ctx.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED }
            val nearby = Build.VERSION.SDK_INT < 31 || granted(Manifest.permission.BLUETOOTH_CONNECT)
            val located = granted(Manifest.permission.ACCESS_FINE_LOCATION) || granted(Manifest.permission.ACCESS_COARSE_LOCATION)
            var types = 0
            if (notice?.gps == true && located) types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
            if (nearby && (notice?.bluetooth == true || types == 0)) types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE
            return types
        }

        fun build(ctx: Context, notice: LiveNotice?): Notification {
            val nm = manager(ctx)
            if (nm.getNotificationChannel(LIVE_CHANNEL) == null) {
                nm.createNotificationChannel(NotificationChannel(LIVE_CHANNEL, ctx.getString(R.string.channel_live),
                    NotificationManager.IMPORTANCE_LOW).apply {
                    description = ctx.getString(R.string.channel_live_text)
                    setShowBadge(false)
                })
            }
            val open = PendingIntent.getActivity(ctx, 10,
                Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val b = Notification.Builder(ctx, LIVE_CHANNEL)
                .setSmallIcon(R.drawable.ic_notify)
                .setContentTitle(notice?.title?.ifBlank { null } ?: ctx.getString(R.string.app_name))
                .setContentText(notice?.text ?: "")
                .setContentIntent(open)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setCategory(Notification.CATEGORY_WORKOUT)
                .setVisibility(Notification.VISIBILITY_PUBLIC)   // nothing private: the time and the numbers
            if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
            if (notice != null) {
                val icon = Icon.createWithResource(ctx, R.drawable.ic_notify)
                if (notice.pausable) {
                    val toggle = if (notice.paused) ACTION_RESUME else ACTION_PAUSE
                    val press = PendingIntent.getService(ctx, 11, Intent(ctx, LiveService::class.java).setAction(toggle),
                        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
                    b.addAction(Notification.Action.Builder(icon, if (notice.paused) notice.resume else notice.pause, press).build())
                }
                // End opens the app (unlocking first on the lock screen): the page pauses and offers Finish
                val end = PendingIntent.getActivity(ctx, 12,
                    Intent(ctx, MainActivity::class.java).setAction(ACTION_END).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
                b.addAction(Notification.Action.Builder(icon, notice.end, end).build())
            }
            return b.build()
        }
    }
}

/** The foreground service itself: the notification and the wake lock, for as long as something is live. */
class LiveService : Service() {
    private var wake: PowerManager.WakeLock? = null
    private var types = -1

    /** startForeground() went through: stopping is safe now. */
    var foreground = false
        private set

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        instance = this
        wake = (getSystemService(Context.POWER_SERVICE) as PowerManager)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Momentum:live").apply {
                setReferenceCounted(false)
                acquire(WAKE_MAX_MS)
            }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            Live.ACTION_PAUSE -> Live.fromNotification("pause")
            Live.ACTION_RESUME -> Live.fromNotification("resume")
            else -> {
                // started by startForegroundService: go foreground first, always (Android ends the app otherwise),
                // then stop at once when the activity ended meanwhile or Android refused
                if (!foreground) foreground = goForeground(Live.current ?: Live.asked)
                if (!foreground || Live.current == null) finish()
                return START_NOT_STICKY
            }
        }
        if (!foreground) stopSelf()   // a button of a notification left behind: nothing is live
        return START_NOT_STICKY
    }

    /** The type follows the live activity (a session's outdoor part needs location). */
    fun retype() {
        if (!foreground || Build.VERSION.SDK_INT < 29) return
        val want = Live.types(this, Live.current)
        if (want == types || want == 0) return
        goForeground(Live.current)
    }

    private fun goForeground(notice: LiveNotice?): Boolean {
        val notification = Live.build(this, notice)
        return try {
            if (Build.VERSION.SDK_INT >= 29) {
                val t = Live.types(this, notice)
                startForeground(LIVE_ID, notification, t)
                types = t
            } else {
                startForeground(LIVE_ID, notification)
            }
            true
        } catch (e: Exception) {   // no permission for the type, or not allowed from the background
            Log.w(MainActivity.TAG, "The live service could not go foreground: ${e.message}")
            false
        }
    }

    fun finish() {
        if (foreground) stopForeground(STOP_FOREGROUND_REMOVE)
        foreground = false
        stopSelf()
    }

    override fun onDestroy() {
        wake?.let { if (it.isHeld) it.release() }
        wake = null
        if (instance === this) instance = null
        Live.requested = false
        super.onDestroy()
    }

    companion object {
        @Volatile var instance: LiveService? = null
            private set
    }
}
