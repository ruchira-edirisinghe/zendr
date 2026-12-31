package dev.zendr.companion

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.net.Uri
import android.provider.Settings
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.background
import androidx.compose.material3.Icon
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.size

/** What an alert is about. Each has its own sound. */
enum class AlertKind(val key: String, val channel: String, val title: String, val usual: String) {
    Needs("needs", "Agents that need you", "An agent needs you", "request"),
    Finished("finished", "Agents that finished", "An agent finished", "done"),
}

/**
 * The sounds alerts play: the same ones Zendr has on the computer, the phone's own, or none.
 * Android fixes a channel's sound when it's made, so each sound is its own channel and picking
 * another replaces it.
 */
object AlertSounds {
    const val PHONE = "phone"
    const val NONE = "none"
    val ALL = listOf(
        "chime" to R.raw.sound_chime, "ping" to R.raw.sound_ping, "marimba" to R.raw.sound_marimba, "glass" to R.raw.sound_glass,
        "soft" to R.raw.sound_soft, "pop" to R.raw.sound_pop, "knock" to R.raw.sound_knock, "alert" to R.raw.sound_alert,
        // Zendr's own, one for each kind.
        "request" to R.raw.sound_request, "done" to R.raw.sound_done,
    )
    private val PLAIN by lazy { AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build() }
    private var player: MediaPlayer? = null

    fun label(sound: String) = when (sound) {
        PHONE -> "The phone's own"
        NONE -> "No sound"
        "request", "done" -> "Zendr"
        else -> sound.replaceFirstChar { it.uppercase() }
    }

    /** What there is to pick for a kind, its usual one first. */
    fun choices(kind: AlertKind) = listOf(kind.usual) + ALL.map { it.first }.filter { s -> AlertKind.entries.none { it.usual == s } } + PHONE + NONE

    fun channel(kind: AlertKind, sound: String) = "alerts-${kind.key}-$sound"

    /** Where alerts go in the quiet hours: seen, not heard. */
    const val QUIET = "quiet"

    /** True when [now] (minutes of the day) is between the two, over midnight too. */
    fun quiet(now: Int, from: Int, to: Int): Boolean = if (from <= to) now in from until to else now >= from || now < to

    private fun uri(context: Context, sound: String): Uri? = when (sound) {
        PHONE -> Settings.System.DEFAULT_NOTIFICATION_URI
        else -> ALL.firstOrNull { it.first == sound }?.let { Uri.parse("android.resource://${context.packageName}/${it.second}") }
    }

    /** The channel for each kind with the sound picked for it; those of other sounds go. */
    fun channels(context: Context, store: Store) {
        val nm = context.getSystemService(NotificationManager::class.java)
        val wanted = AlertKind.entries.associateBy { channel(it, store.sound(it)) }
        for (c in nm.notificationChannels) if ((c.id == "alerts" || c.id.startsWith("alerts-")) && c.id !in wanted) nm.deleteNotificationChannel(c.id)
        nm.createNotificationChannel(NotificationChannel(QUIET, "In quiet hours", NotificationManager.IMPORTANCE_LOW))
        for ((id, kind) in wanted) {
            nm.createNotificationChannel(NotificationChannel(id, kind.channel, NotificationManager.IMPORTANCE_HIGH).apply {
                setSound(uri(context, store.sound(kind)), PLAIN)
                enableVibration(true)
            })
        }
    }

    fun play(context: Context, sound: String) {
        stop()
        val uri = uri(context, sound) ?: return
        player = runCatching {
            MediaPlayer().apply {
                setAudioAttributes(PLAIN)
                setDataSource(context, uri)
                setOnCompletionListener { stop() }
                prepare()
                start()
            }
        }.getOrNull()
    }

    fun stop() {
        player?.release()
        player = null
    }

    /** Android's own page for this app's notifications. */
    fun openSettings(context: Context) {
        runCatching {
            context.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }
}

/** Picks the sound for one kind of alert; tapping one plays it. */
@Composable
fun SoundPicker(store: Store, kind: AlertKind, onClose: () -> Unit) {
    val context = LocalContext.current
    val t = tones
    var picked by remember { mutableStateOf(store.sound(kind)) }
    DisposableEffect(Unit) { onDispose { AlertSounds.stop() } }
    Dialog(if (kind == AlertKind.Needs) "When an agent needs you" else "When an agent finishes", onClose, close = "Done") {
        for (sound in AlertSounds.choices(kind)) {
            val on = picked == sound
            Row(
                Modifier.fillMaxWidth().padding(vertical = 2.dp).clip(CONTROL).background(if (on) t.fill.copy(alpha = 0.2f) else t.card).selectable(on, role = Role.RadioButton) {
                    picked = sound
                    store.setSound(kind, sound)
                    AlertSounds.channels(context, store)
                    AlertSounds.play(context, sound)
                }.padding(horizontal = 13.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(if (sound == AlertSounds.NONE) Glyphs.Cross else Glyphs.Wave, null, tint = if (on) t.accent else t.dim, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(12.dp))
                Text(AlertSounds.label(sound), fontSize = 15.5.sp, color = if (on) t.accent else t.text, fontWeight = if (on) FontWeight.SemiBold else FontWeight.Medium, modifier = Modifier.weight(1f))
                if (on) Icon(Glyphs.Tick, null, tint = t.accent, modifier = Modifier.size(18.dp))
            }
        }
    }
}
