package dev.zendr.companion

import android.app.KeyguardManager
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.TimePicker
import androidx.compose.material3.TimePickerDefaults
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.util.Locale

/** "22:00" for minutes of the day. */
fun hour(minutes: Int): String = String.format(Locale.US, "%02d:%02d", minutes / 60 % 24, minutes % 60)

/** Everything you can set, on one page. */
@Composable
fun SettingsPlace(store: Store, onAbout: () -> Unit, onPair: () -> Unit, onComputers: () -> Unit, onLock: () -> Unit, say: (String) -> Unit) {
    val t = tones
    val context = LocalContext.current
    var computers by remember { mutableStateOf(store.computers()) }
    var forget by remember { mutableStateOf<Computer?>(null) }
    var sound by remember { mutableStateOf<AlertKind?>(null) }
    var picking by remember { mutableStateOf<Boolean?>(null) }
    val (alerts, setAlerts) = rememberAlertsSwitch(store)
    // Each switch, as it is now.
    var needs by remember { mutableStateOf(store.wants(AlertKind.Needs)) }
    var finished by remember { mutableStateOf(store.wants(AlertKind.Finished)) }
    var quiet by remember { mutableStateOf(store.quiet) }
    var quietFrom by remember { mutableStateOf(store.quietFrom) }
    var quietTo by remember { mutableStateOf(store.quietTo) }
    var own by remember { mutableStateOf(store.ownWidth) }
    var size by remember { mutableStateOf(store.textSize) }
    var awake by remember { mutableStateOf(store.awake) }
    var haptics by remember { mutableStateOf(store.haptics) }
    var lock by remember { mutableStateOf(store.lock) }
    var sounds by remember { mutableStateOf(AlertKind.entries.associateWith { store.sound(it) }) }

    Column(Modifier.fillMaxSize()) {
        Bar("Settings")
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 14.dp).padding(bottom = 26.dp)) {
            Title("Look", Modifier.padding(top = 0.dp))
            Card {
                Row(Modifier.padding(12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for ((key, label) in Appearance.CHOICES) LookCard(key, label, Appearance.theme == key, Modifier.weight(1f)) {
                        Appearance.set(store, key)
                        if (key == "computer" && Appearance.computer == null) say("It takes your computer's colours the next time they connect.")
                    }
                }
            }

            Title("Alerts")
            Card {
                ToggleRow("Alert me", "When an agent needs you or finishes, even with the app closed.", Glyphs.Bell, on = alerts, onChange = setAlerts)
                AnimatedVisibility(alerts, enter = expandVertically() + fadeIn(), exit = shrinkVertically() + fadeOut()) {
                    Column {
                        Line()
                        ToggleRow("An agent needs you", null, Glyphs.Chat, t.blocked, needs) { needs = it; store.setWants(AlertKind.Needs, it) }
                        Line()
                        ToggleRow("An agent finished", null, Glyphs.Tick, t.done, finished) { finished = it; store.setWants(AlertKind.Finished, it) }
                        for (k in AlertKind.entries) {
                            Line()
                            SettingRow(if (k == AlertKind.Needs) "Sound when one needs you" else "Sound when one finishes", AlertSounds.label(sounds.getValue(k)), Glyphs.Wave, onClick = { sound = k })
                        }
                        Line()
                        ToggleRow("Quiet hours", if (quiet) "No sound from ${hour(quietFrom)} to ${hour(quietTo)}." else "Alerts without a sound at night.", Glyphs.Zzz, t.hues[4], quiet) { quiet = it; store.quiet = it }
                        AnimatedVisibility(quiet) {
                            Row(Modifier.padding(start = 63.dp, end = 14.dp, bottom = 13.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                QuietButton("From ${hour(quietFrom)}", Modifier.weight(1f), compact = true) { picking = true }
                                QuietButton("To ${hour(quietTo)}", Modifier.weight(1f), compact = true) { picking = false }
                            }
                        }
                    }
                }
                Line()
                SettingRow("The phone's own settings", "Volume, vibration and the lock screen.", Glyphs.Gear, t.muted, onClick = { AlertSounds.openSettings(context) })
            }

            Title("Computers", count = computers.size.takeIf { it > 0 })
            Card {
                for (c in computers) {
                    val (word, color) = connection(Desks.of(c.id))
                    SettingRow(c.name, "$word, code ${c.code}" + if (c.node != null) ". From any network." else ". Only on its own network.", Glyphs.Laptop, color) {
                        IconAction(Glyphs.Trash, "Forget ${c.name}", t.dim) { forget = c }
                    }
                    Line()
                }
                SettingRow("Add a computer", "Scan the code in Zendr, under Settings, Phone.", Glyphs.Plus, onClick = onPair)
            }

            Title("Terminal")
            Card {
                Column(Modifier.padding(14.dp)) {
                    Text("Text size", fontSize = 15.5.sp, fontWeight = FontWeight.Medium)
                    Text("Pinch a terminal to set any size.", fontSize = 13.sp, color = t.muted, modifier = Modifier.padding(bottom = 10.dp))
                    val sizes = listOf("0" to "Usual", "10" to "Small", "14" to "Large", "17" to "Larger")
                    Segments(sizes, sizes.minByOrNull { kotlin.math.abs(it.first.toFloat() - size) }!!.first) { size = it.toFloat(); store.textSize = size }
                }
                Line()
                ToggleRow("Use this phone's width", if (own) "An open terminal is laid out to fit this phone." else "It keeps the computer's width: swipe sideways to see it all.", Glyphs.Width, on = own) { own = it; store.ownWidth = it }
                Line()
                ToggleRow("Keep the screen on", "While a terminal is open.", Glyphs.Sun, t.working, awake) { awake = it; store.awake = it }
                Line()
                ToggleRow("Feel the keys", "A light tap under your finger.", Glyphs.Keys, t.hues[5], haptics) { haptics = it; store.haptics = it }
            }

            Title("Privacy")
            Card {
                ToggleRow("Lock Zendr", "Opens with this phone's fingerprint, face or PIN, and stays out of the recent apps.", Glyphs.Lock, t.done, lock) { on ->
                    if (on && context.getSystemService(KeyguardManager::class.java)?.isDeviceSecure != true) say("Set a screen lock on this phone first.")
                    else { lock = on; store.lock = on; onLock() }
                }
            }

            Title("About")
            Card {
                Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                    ZendrLogo(52.dp)
                    Spacer(Modifier.width(14.dp))
                    Column(Modifier.weight(1f)) {
                        Text("Zendr", fontSize = 19.sp, fontWeight = FontWeight.Bold)
                        Text("Version ${remember { Updates.installed(context) }}", fontSize = 13.5.sp, color = t.muted)
                    }
                }
                Line(0.dp)
                UpdatesRow(store)
                Line()
                SettingRow("More about Zendr", "The project, its source and how to report a problem.", Glyphs.Info, onClick = onAbout)
            }
            Credits()
        }
    }

    sound?.let { k -> SoundPicker(store, k) { sounds = AlertKind.entries.associateWith { store.sound(it) }; sound = null } }
    picking?.let { from ->
        HourPicker(if (from) "Quiet from" else "Quiet until", if (from) quietFrom else quietTo, { picking = null }) {
            if (from) { quietFrom = it; store.quietFrom = it } else { quietTo = it; store.quietTo = it }
            picking = null
        }
    }
    forget?.let { c ->
        Dialog("Forget ${c.name}?", { forget = null }, sure = "Forget", danger = true, onSure = {
            store.remove(c.id)
            Feed.forget(store, c.id)
            computers = store.computers()
            Desks.refresh(store)
            forget = null
            onComputers()
        }) {
            Text("This phone stops reaching it, and what runs there goes on. You can scan its code again any time.", fontSize = 15.sp, lineHeight = 21.sp, color = t.muted)
        }
    }
}

/** A look, drawn small in its own colours. */
@Composable
private fun LookCard(key: String, label: String, on: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val t = tones
    val its = tonesFor(key)
    Column(modifier.press(RoundedCornerShape(14.dp), onClick = onClick).semantics { role = Role.RadioButton; selected = on }.padding(2.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        val back = if (key == "system") Brush.horizontalGradient(0.5f to Tones.Light.canvas, 0.5f to Tones.Dark.canvas) else Brush.verticalGradient(listOf(its.canvas, its.canvas))
        Column(
            Modifier.fillMaxWidth().height(84.dp).border(if (on) 2.dp else 1.dp, if (on) t.accent else t.line, RoundedCornerShape(13.dp)).padding(3.dp)
                .background(back, RoundedCornerShape(10.dp)).padding(7.dp),
            verticalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            val card = if (key == "system") Tones.Dark.raised else its.card
            val ink = if (key == "system") Tones.Dark.dim else its.dim
            Box(Modifier.width(26.dp).height(4.dp).background(ink, CircleShape))
            for (c in listOf(its.blocked, its.working)) Row(Modifier.fillMaxWidth().background(card, RoundedCornerShape(5.dp)).padding(5.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(6.dp).background(c, CircleShape))
                Spacer(Modifier.width(4.dp))
                Box(Modifier.weight(1f).height(3.dp).background(ink.copy(alpha = 0.6f), CircleShape))
            }
            Box(Modifier.width(30.dp).height(9.dp).background(its.fill, RoundedCornerShape(4.dp)))
        }
        Spacer(Modifier.height(7.dp))
        Text(label, fontSize = 13.sp, fontWeight = if (on) FontWeight.SemiBold else FontWeight.Medium, color = if (on) t.accent else t.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Spacer(Modifier.height(2.dp))
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun HourPicker(title: String, minutes: Int, onClose: () -> Unit, onPick: (Int) -> Unit) {
    val t = tones
    val state = rememberTimePickerState(minutes / 60, minutes % 60, is24Hour = true)
    Dialog(title, onClose, sure = "Set", onSure = { onPick(state.hour * 60 + state.minute) }) {
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
            TimePicker(state, colors = TimePickerDefaults.colors(clockDialColor = t.raised, selectorColor = t.fill, clockDialSelectedContentColor = t.onFill, timeSelectorSelectedContainerColor = t.fill.copy(alpha = 0.25f), timeSelectorUnselectedContainerColor = t.raised))
        }
    }
}
