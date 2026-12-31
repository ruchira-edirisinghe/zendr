package dev.zendr.companion

import android.Manifest
import android.content.Context
import android.os.Build
import android.text.format.DateUtils
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.util.Calendar

/** Reading one here reads it on its computer too. */
object Reading {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    /** Marks these read, or all of them. */
    fun mark(store: Store, only: Note? = null) {
        val fresh = Feed.list(store).filter { !it.read && (only == null || it.id == only.id) }
        if (fresh.isEmpty()) return
        Feed.markRead(store, only?.id)
        for ((id, entries) in Feed.entries(fresh)) {
            val c = store.computers().firstOrNull { it.id == id } ?: continue
            // Away now: it stays read here, and the computer keeps its own dot.
            scope.launch { runCatching { Api.seen(store, c, entries) } }
        }
    }
}

/** Turns the alerts on, with Android's leave to show them. */
@Composable
fun rememberAlertsSwitch(store: Store): Pair<Boolean, (Boolean) -> Unit> {
    val context: Context = LocalContext.current
    var on by remember { mutableStateOf(store.alerts) }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }
    return on to { v ->
        on = v
        store.alerts = v
        if (v) {
            if (Build.VERSION.SDK_INT >= 33) ask.launch(Manifest.permission.POST_NOTIFICATIONS)
            WatchService.start(context)
        } else WatchService.stop(context)
    }
}

/** Everything that happened: agents that needed you or finished, and new versions. The same list as the computer's. */
@Composable
fun AlertsPlace(store: Store, onSettings: () -> Unit, onOpen: (Note) -> Unit) {
    val t = tones
    val notes = remember(Feed.version) { Feed.list(store) }
    var clearing by remember { mutableStateOf(false) }
    val (alerts, setAlerts) = rememberAlertsSwitch(store)
    // New ones keep their dot while you look; leaving marks them all seen.
    DisposableEffect(Unit) { onDispose { Reading.mark(store) } }

    Column(Modifier.fillMaxSize()) {
        val fresh = notes.count { !it.read }
        Bar("Alerts", sub = { Text(if (fresh > 0) "$fresh new" else "All read", fontSize = 14.sp, color = t.muted) }) {
            if (fresh > 0) IconAction(Glyphs.Tick, "Mark all as read") { Reading.mark(store) }
            if (notes.isNotEmpty()) IconAction(Glyphs.Trash, "Clear all") { clearing = true }
        }
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(start = 14.dp, end = 14.dp, top = 4.dp, bottom = 24.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (!alerts) item(key = "turn-on") {
                Card {
                    Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                        IconTile(Glyphs.Bell, size = 40.dp)
                        Column(Modifier.weight(1f).padding(horizontal = 13.dp)) {
                            Text("Hear about it right away", fontSize = 15.5.sp, fontWeight = FontWeight.SemiBold)
                            Text("With Alert me on, this phone tells you when an agent needs you, even with the app closed.", fontSize = 13.5.sp, lineHeight = 18.sp, color = t.muted)
                        }
                        QuietButton("Turn on", color = t.accent, compact = true) { setAlerts(true) }
                    }
                }
            }
            if (notes.isEmpty()) item(key = "empty") {
                Empty("All caught up", "When an agent needs you or finishes, or a new Zendr is out, you'll find it here.", Modifier.padding(top = 36.dp), art = { BellArt() }) {
                    if (alerts) {
                        Spacer(Modifier.height(18.dp))
                        QuietButton("Sounds and quiet hours", icon = Glyphs.Wave, onClick = onSettings)
                    }
                }
            } else {
                notes.groupBy { day(it.at) }.forEach { (label, group) ->
                    item(key = "day-$label") { Title(label) }
                    items(group, key = { it.id }) { n -> NoteRow(store, n, Modifier.animateItem()) { Reading.mark(store, n); onOpen(n) } }
                }
                item(key = "foot") {
                    Text("Swipe one away to remove it from this phone.", fontSize = 12.5.sp, color = t.dim, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(top = 12.dp))
                }
            }
        }
    }

    if (clearing) Dialog("Clear all alerts?", { clearing = false }, sure = "Clear", danger = true, onSure = { Reading.mark(store); Feed.clear(store); clearing = false }) {
        Text("They go from this phone. Your sessions, and the inbox on your computer, stay.", fontSize = 15.sp, lineHeight = 21.sp, color = t.muted)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun NoteRow(store: Store, n: Note, modifier: Modifier, onOpen: () -> Unit) {
    val t = tones
    val swipe = rememberSwipeToDismissBoxState(confirmValueChange = {
        if (it != SwipeToDismissBoxValue.Settled) Feed.remove(store, n.id)
        it != SwipeToDismissBoxValue.Settled
    })
    SwipeToDismissBox(
        swipe, modifier = modifier,
        backgroundContent = {
            if (swipe.dismissDirection != SwipeToDismissBoxValue.Settled) Box(
                Modifier.fillMaxSize().background(t.blocked.copy(alpha = 0.16f), CARD).padding(horizontal = 22.dp),
                contentAlignment = if (swipe.dismissDirection == SwipeToDismissBoxValue.EndToStart) Alignment.CenterEnd else Alignment.CenterStart,
            ) { Icon(Glyphs.Trash, "Remove", tint = t.blocked, modifier = Modifier.size(21.dp)) }
        },
    ) {
        val accent = when (n.kind) { "blocked" -> t.blocked; "done" -> t.done; else -> t.accent }
        Card(color = if (n.read) t.card else accent.copy(alpha = 0.07f).compositeOver(t.card), onClick = onOpen) {
            Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                if (n.kind == "update") Box(Modifier.size(42.dp), contentAlignment = Alignment.Center) { ZendrLogo(38.dp) } else AppBadge(n.app, status = n.kind)
                Spacer(Modifier.width(14.dp))
                Column(Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(n.title, fontSize = 15.sp, fontWeight = if (n.read) FontWeight.Medium else FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        Spacer(Modifier.width(8.dp))
                        Text(ago(n.at), fontSize = 12.sp, color = t.dim)
                        if (!n.read) Box(Modifier.padding(start = 7.dp).size(8.dp).background(accent, CircleShape))
                    }
                    Text(n.text, fontSize = 13.5.sp, lineHeight = 18.sp, color = t.muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}

private fun ago(at: Long): String {
    val now = System.currentTimeMillis()
    return if (now - at < DateUtils.MINUTE_IN_MILLIS) "Now"
    else DateUtils.getRelativeTimeSpanString(at, now, DateUtils.MINUTE_IN_MILLIS, DateUtils.FORMAT_ABBREV_RELATIVE).toString()
}

/** Today, Yesterday or Earlier. */
private fun day(at: Long): String {
    val start = Calendar.getInstance().apply {
        set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
    }.timeInMillis
    return when {
        at >= start -> "Today"
        at >= start - DateUtils.DAY_IN_MILLIS -> "Yesterday"
        else -> "Earlier"
    }
}
