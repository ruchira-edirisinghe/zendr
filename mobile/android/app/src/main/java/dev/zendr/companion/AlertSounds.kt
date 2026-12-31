package dev.zendr.companion

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.net.Uri
import android.provider.Settings
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
    private val PLAIN = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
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

    private fun uri(context: Context, sound: String): Uri? = when (sound) {
        PHONE -> Settings.System.DEFAULT_NOTIFICATION_URI
        else -> ALL.firstOrNull { it.first == sound }?.let { Uri.parse("android.resource://${context.packageName}/${it.second}") }
    }

    /** The channel for each kind with the sound picked for it; those of other sounds go. */
    fun channels(context: Context, store: Store) {
        val nm = context.getSystemService(NotificationManager::class.java)
        val wanted = AlertKind.entries.associateBy { channel(it, store.sound(it)) }
        for (c in nm.notificationChannels) if ((c.id == "alerts" || c.id.startsWith("alerts-")) && c.id !in wanted) nm.deleteNotificationChannel(c.id)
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

/** Picks the sound for each kind of alert; tapping one plays it. */
@Composable
fun SoundPicker(store: Store, onClose: () -> Unit) {
    val context = LocalContext.current
    var kind by remember { mutableStateOf<AlertKind?>(null) }
    var picked by remember { mutableStateOf(AlertKind.entries.associateWith { store.sound(it) }) }
    DisposableEffect(Unit) { onDispose { AlertSounds.stop() } }
    val now = kind
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(now?.title ?: "Alert sounds") },
        text = {
            Column(Modifier.heightIn(max = 420.dp).verticalScroll(rememberScrollState())) {
                if (now == null) {
                    for (k in AlertKind.entries) Column(Modifier.fillMaxWidth().clickable { kind = k }.padding(vertical = 12.dp)) {
                        Text(k.title, fontSize = 16.sp, fontWeight = FontWeight.Medium)
                        Text(AlertSounds.label(picked.getValue(k)), fontSize = 13.sp, color = MaterialTheme.colorScheme.primary)
                    }
                    Text(
                        "Volume and vibration are in the phone's settings.", fontSize = 13.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 8.dp),
                    )
                } else {
                    for (sound in AlertSounds.choices(now)) {
                        val on = picked.getValue(now) == sound
                        Row(
                            Modifier.fillMaxWidth().selectable(on, role = Role.RadioButton) {
                                picked = picked + (now to sound)
                                store.setSound(now, sound)
                                AlertSounds.channels(context, store)
                                AlertSounds.play(context, sound)
                            }.padding(vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            RadioButton(selected = on, onClick = null)
                            Spacer(Modifier.width(12.dp))
                            Text(AlertSounds.label(sound), fontSize = 15.sp)
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = { if (now == null) onClose() else kind = null }) { Text(if (now == null) "Done" else "Back") } },
        dismissButton = { if (now == null) TextButton(onClick = { AlertSounds.openSettings(context) }) { Text("Phone settings") } },
    )
}
