package dev.zendr.companion

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.util.Calendar

/** What to say about an agent's change, and what to take back. */
sealed class Alert {
    data class Say(val kind: AlertKind, val session: Session, val again: Boolean) : Alert()
    data class Gone(val terminal: String) : Alert()
}

/** Decides what's worth an alert as a computer's desk changes. Its first look only learns. */
class Watch {
    private var seen: Map<String, String?>? = null
    // What's asked in the alerts that are up, by terminal.
    private val up = HashMap<String, List<Answer>>()

    fun look(desk: Desk): List<Alert> {
        val now = desk.spaces.flatMap { it.sessions }
        val before = seen
        seen = now.associate { it.terminal to it.status }
        if (before == null) return emptyList()
        val out = mutableListOf<Alert>()
        for (s in now) {
            val was = before[s.terminal]
            val asks = desk.answers(s)
            when {
                s.status == "blocked" && was != "blocked" -> { up[s.terminal] = asks; out += Alert.Say(AlertKind.Needs, s, false) }
                // Its answers come a moment after its question: the same alert, now with buttons.
                s.status == "blocked" && s.terminal in up && asks != up[s.terminal] -> { up[s.terminal] = asks; out += Alert.Say(AlertKind.Needs, s, true) }
                s.status == "done" && was == "working" -> out += Alert.Say(AlertKind.Finished, s, false)
                s.status != "blocked" && up.remove(s.terminal) != null -> out += Alert.Gone(s.terminal)
            }
            if (s.status == "done") up.remove(s.terminal)
        }
        for (t in up.keys - now.map { it.terminal }.toSet()) { up.remove(t); out += Alert.Gone(t) }
        return out
    }
}

/**
 * "Alert me": while on, follows every paired computer ([Desks]) and posts a notification the moment
 * an agent starts needing you or finishes, with its answers as buttons. Android keeps it alive with
 * a quiet notification of its own (a foreground service); turning alerts off stops it.
 */
class WatchService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val watches = HashMap<String, Watch>()
    private var running = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        Anywhere.prepare(this)
        channels(this)
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE,
        )
        val ongoing = NotificationCompat.Builder(this, CHANNEL_WATCH)
            .setSmallIcon(R.drawable.ic_notify)
            .setContentTitle("Watching your agents")
            .setContentText("You'll get an alert when one needs you.")
            .setContentIntent(open)
            .setOngoing(true)
            .setSilent(true)
            .build()
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(ID_WATCH, ongoing, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(ID_WATCH, ongoing, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(ID_WATCH, ongoing)
        }
        if (!running) {
            running = true
            val store = Store(this)
            Desks.onDesk = { c, desk -> look(store, c, desk) }
            Desks.hold(store, "watch")
            scope.launch { updates(store) }
        }
        return START_STICKY
    }

    private fun look(store: Store, c: Computer, desk: Desk) {
        val alerts = synchronized(watches) { watches.getOrPut(c.id) { Watch() }.look(desk) }
        for (a in alerts) when (a) {
            is Alert.Gone -> NotificationManagerCompat.from(this).cancel(id(c.id, a.terminal))
            is Alert.Say -> if (store.wants(a.kind)) alert(store, c, desk, a)
        }
    }

    /** A new version: noted in the list and, once, as a notification. */
    private suspend fun updates(store: Store) {
        while (scope.isActive) {
            if (!store.alerts) {
                stopSelf()
                return
            }
            val noted = store.notedVersion
            Updates.checkNow(this, store)
            Updates.latest?.takeIf { store.notedVersion != noted && it.version == store.notedVersion }?.let { update(it) }
            delay(60_000)
        }
    }

    private fun mayPost() = Build.VERSION.SDK_INT < 33 ||
        ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    private fun alert(store: Store, c: Computer, desk: Desk, a: Alert.Say) {
        if (!mayPost()) return
        val s = a.session
        val open = Intent(this, MainActivity::class.java)
            .putExtra(MainActivity.EXTRA_COMPUTER, c.id)
            .putExtra(MainActivity.EXTRA_TERMINAL, s.terminal)
            .putExtra(MainActivity.EXTRA_TITLE, s.title)
            .putExtra(MainActivity.EXTRA_APP, s.app)
            .putExtra(MainActivity.EXTRA_STATUS, s.status)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val id = id(c.id, s.terminal)
        val pending = PendingIntent.getActivity(this, id, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val now = Calendar.getInstance().let { it[Calendar.HOUR_OF_DAY] * 60 + it[Calendar.MINUTE] }
        val quiet = store.quiet && AlertSounds.quiet(now, store.quietFrom, store.quietTo)
        val space = desk.spaces.firstOrNull { it.sessions.contains(s) }?.name
        // With the lock on, what an agent says stays behind it.
        val says = desk.says[s.terminal]?.takeIf { !store.lock }
        val where = listOfNotNull(space, c.name).joinToString(" on ")
        val b = NotificationCompat.Builder(this, if (quiet) AlertSounds.QUIET else AlertSounds.channel(a.kind, store.sound(a.kind)))
            .setSmallIcon(R.drawable.ic_notify)
            .setColor(if (a.kind == AlertKind.Needs) 0xFFE5534B.toInt() else 0xFF2FBF71.toInt())
            .setContentTitle(if (a.kind == AlertKind.Needs) "${s.title} needs you" else "${s.title} finished")
            .setContentText(says ?: if (a.kind == AlertKind.Needs) "In $where. Tap to answer." else "In $where.")
            .setSubText(if (says != null) where else null)
            .setStyle(says?.let { NotificationCompat.BigTextStyle().bigText(it) })
            .setContentIntent(pending)
            .setAutoCancel(true)
            .setOnlyAlertOnce(a.again)
            .setPriority(if (quiet) NotificationCompat.PRIORITY_LOW else NotificationCompat.PRIORITY_HIGH)
        // Android shows three at most; with more to choose from, it's for the app.
        desk.answers(s).takeIf { it.size in 1..3 && !store.lock }?.forEachIndexed { i, answer ->
            val say = Intent(this, AnswerReceiver::class.java).putExtra("computer", c.id).putExtra("terminal", s.terminal).putExtra("key", answer.key).putExtra("id", id)
            val action = PendingIntent.getBroadcast(this, id * 7 + i, say, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            // From the lock screen, only once the phone is unlocked.
            b.addAction(NotificationCompat.Action.Builder(0, answer.label, action).setAuthenticationRequired(true).build())
        }
        NotificationManagerCompat.from(this).notify(id, b.build())
    }

    private fun update(r: Release) {
        if (!mayPost()) return
        val open = Intent(this, MainActivity::class.java)
            .putExtra(MainActivity.EXTRA_UPDATE, true)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val pending = PendingIntent.getActivity(this, ID_UPDATE, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val n = NotificationCompat.Builder(this, CHANNEL_UPDATES)
            .setSmallIcon(R.drawable.ic_notify)
            .setContentTitle("Zendr ${r.version} is out")
            .setContentText("Tap to see what's new and download it.")
            .setContentIntent(pending)
            .setAutoCancel(true)
            .build()
        NotificationManagerCompat.from(this).notify(ID_UPDATE, n)
    }

    override fun onDestroy() {
        Desks.onDesk = null
        Desks.release("watch")
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        private const val CHANNEL_WATCH = "watch"
        private const val CHANNEL_UPDATES = "updates"
        private const val ID_WATCH = 1
        private const val ID_UPDATE = 2

        fun id(computer: String, terminal: String) = (computer + terminal).hashCode()

        fun channels(context: Context) {
            if (Build.VERSION.SDK_INT < 26) return
            val nm = context.getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(NotificationChannel(CHANNEL_WATCH, "Watching", NotificationManager.IMPORTANCE_MIN))
            AlertSounds.channels(context, Store(context))
            nm.createNotificationChannel(NotificationChannel(CHANNEL_UPDATES, "New versions", NotificationManager.IMPORTANCE_DEFAULT))
        }

        fun start(context: Context) = ContextCompat.startForegroundService(context, Intent(context, WatchService::class.java))
        fun stop(context: Context) = context.stopService(Intent(context, WatchService::class.java))
    }
}

/** An answer given on an alert: pressed in its terminal, if it still asks. */
class AnswerReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val store = Store(context)
        val c = store.computers().firstOrNull { it.id == intent.getStringExtra("computer") } ?: return
        val terminal = intent.getStringExtra("terminal") ?: return
        val key = intent.getStringExtra("key") ?: return
        val id = intent.getIntExtra("id", 0)
        Anywhere.prepare(context)
        val pending = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                val asks = Api.desk(store, c, null, 0)?.let { d -> d.session(terminal)?.let(d::answers) }.orEmpty()
                asks.firstOrNull { it.key == key }?.let { Api.answer(store, c, terminal, it) }
                NotificationManagerCompat.from(context).cancel(id)
            } catch (e: Exception) {
                // It stays up, so you see it wasn't answered.
            } finally {
                pending.finish()
            }
        }
    }
}

/** Goes on watching after the phone restarted, or the app was updated. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (Store(context).alerts) runCatching { WatchService.start(context) }
    }
}
