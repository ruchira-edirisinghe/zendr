package dev.zendr.companion

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/** Does things on the computer you're on, and says so when one didn't work. */
class Doer(private val scope: CoroutineScope, private val snack: SnackbarHostState, val store: Store, val computer: Computer?) {
    fun say(text: String) { scope.launch { snack.currentSnackbarData?.dismiss(); snack.showSnackbar(text) } }

    fun run(said: String? = null, failed: () -> Unit = {}, block: suspend (Computer) -> Unit) {
        val c = computer ?: return
        scope.launch {
            runCatching { block(c) }.onSuccess { said?.let(::say) }.onFailure { failed(); say(it.message ?: "That didn't work") }
        }
    }
}

/** Which of the paired computers you're on. */
fun current(store: Store): Computer? = store.computers().let { all -> all.firstOrNull { it.id == store.current } ?: all.firstOrNull() }

/** The app's four places, with their bar at the bottom. */
@Composable
fun Shell(
    store: Store, place: Place, onPlace: (Place) -> Unit, onOpen: (Screen) -> Unit, onPair: () -> Unit, onUpdate: () -> Unit, onLock: () -> Unit,
    said: String? = null, onSaid: () -> Unit = {},
) {
    val scope = rememberCoroutineScope()
    val snack = remember { SnackbarHostState() }
    var computer by remember { mutableStateOf(current(store)) }
    var switching by remember { mutableStateOf(false) }
    val look = Desks.of(computer?.id)
    val doer = remember(computer) { Doer(scope, snack, store, computer) }
    LaunchedEffect(said) { if (said != null) { doer.say(said); onSaid() } }
    fun open(s: Session) { computer?.let { onOpen(Screen.Terminal(it.id, s.terminal, s.title, s.app, s.status)) } }
    fun pick(c: Computer?) { store.current = c?.id; computer = c ?: current(store) }

    Column(Modifier.fillMaxSize()) {
        Box(Modifier.weight(1f).consumeWindowInsets(WindowInsets.navigationBars)) {
            AnimatedContent(
                place, label = "place",
                transitionSpec = { (fadeIn(tween(200)) + scaleIn(tween(240), initialScale = 0.985f)) togetherWith fadeOut(tween(110)) },
            ) { p ->
                when (p) {
                    Place.Sessions -> SessionsPlace(doer, look, onSwitch = { switching = true }, onPair = onPair, onOpen = ::open, onStarted = onOpen)
                    Place.Hub -> HubPlace(doer, look, onSwitch = { switching = true }, onPair = onPair, onChat = { computer?.let { onOpen(Screen.Chat(it.id)) } }, onOpen = ::open)
                    Place.Alerts -> AlertsPlace(store, onSettings = { onPlace(Place.Settings) }, onOpen = { n ->
                        val c = store.computers().firstOrNull { it.id == n.computer }
                        when {
                            n.kind == "update" -> onUpdate()
                            c != null && n.terminal != null -> { pick(c); onOpen(Screen.Terminal(c.id, n.terminal, n.session ?: "Session", n.app)) }
                            c != null -> { pick(c); onPlace(Place.Sessions) }
                        }
                    })
                    Place.Settings -> SettingsPlace(store, onAbout = { onOpen(Screen.About) }, onPair = onPair, onComputers = { pick(null) }, onLock = onLock, say = doer::say)
                }
            }
            SnackbarHost(snack, Modifier.align(Alignment.BottomCenter))
        }
        PlaceBar(store, place, look.desk?.sessions?.count { it.status == "blocked" } ?: 0, onPlace)
    }

    if (switching) ComputersSheet(store, computer, onPick = { pick(it); switching = false }, onPair = { switching = false; onPair() }) { switching = false }
}

private fun icon(p: Place): ImageVector = when (p) {
    Place.Sessions -> Glyphs.Terminals
    Place.Hub -> Glyphs.Hub
    Place.Alerts -> Glyphs.Bell
    Place.Settings -> Glyphs.Sliders
}

@Composable
private fun PlaceBar(store: Store, place: Place, need: Int, onPlace: (Place) -> Unit) {
    val t = tones
    val unread = remember(Feed.version) { Feed.unread(store) }
    Column(Modifier.background(t.card)) {
        Line(0.dp)
        Row(Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.navigationBars).height(64.dp).padding(horizontal = 6.dp)) {
            for (p in Place.entries) {
                val on = p == place
                val c by animateColorAsState(if (on) t.accent else t.muted, label = "place")
                val w by animateDpAsState(if (on) 58.dp else 34.dp, spring(0.7f, 420f), label = "pill")
                val back by animateColorAsState(if (on) t.fill.copy(alpha = if (t.dark) 0.24f else 0.13f) else t.card, label = "pill colour")
                val badge = when (p) { Place.Sessions -> need; Place.Alerts -> unread; else -> 0 }
                Column(
                    Modifier.weight(1f).height(64.dp).selectable(on, remember { MutableInteractionSource() }, indication = null, role = Role.Tab) { onPlace(p) }
                        .semantics { if (badge > 0) contentDescription = "${p.label}, $badge" },
                    horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center,
                ) {
                    Box(Modifier.width(60.dp), contentAlignment = Alignment.Center) {
                        Box(Modifier.size(w, 30.dp).background(back, CircleShape), contentAlignment = Alignment.Center) {
                            Icon(icon(p), null, tint = c, modifier = Modifier.size(21.dp))
                        }
                        if (badge > 0) Box(
                            Modifier.align(Alignment.TopCenter).offset(13.dp, (-1).dp).background(t.card, CircleShape).padding(1.5.dp).background(if (p == Place.Sessions) t.blocked else t.fill, CircleShape)
                                .padding(horizontal = 5.dp),
                        ) { Text(if (badge > 99) "99+" else "$badge", fontSize = 10.sp, lineHeight = 15.sp, fontWeight = FontWeight.Bold, color = if (p == Place.Sessions && t.dark) t.canvas else t.onFill) }
                    }
                    Spacer(Modifier.height(3.dp))
                    Text(p.label, fontSize = 11.5.sp, lineHeight = 14.sp, color = c, fontWeight = if (on) FontWeight.SemiBold else FontWeight.Medium)
                }
            }
        }
    }
}

/** How the phone is getting on with a computer, in a word and a colour. */
@Composable
fun connection(look: Look): Pair<String, androidx.compose.ui.graphics.Color> = when {
    look.problem == Problem.Unpaired -> "Unpaired" to tones.blocked
    look.problem == Problem.Outdated -> "Needs an update" to tones.working
    look.problem != null && look.desk != null -> "Reconnecting…" to tones.working
    look.problem != null -> "Can't reach it" to tones.blocked
    look.desk != null -> "Connected" to tones.done
    else -> "Connecting…" to tones.working
}

/** The computer you're on, in the bar: tap to go to another. */
@Composable
fun ComputerLine(computer: Computer?, look: Look, onSwitch: () -> Unit) {
    if (computer == null) return
    val (word, color) = connection(look)
    Row(Modifier.press(RoundedCornerShape(8.dp), label = "Switch computer", onClick = onSwitch).padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
        StatusDot(if (look.settled && look.problem == null) null else "working", 7.dp, color)
        Spacer(Modifier.width(7.dp))
        Text(computer.name, fontSize = 14.sp, fontWeight = FontWeight.Medium, color = tones.muted, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
        if (word != "Connected") Text("  $word", fontSize = 13.sp, color = color, maxLines = 1)
        Icon(Glyphs.Down, null, tint = tones.dim, modifier = Modifier.padding(start = 3.dp).size(15.dp))
    }
}

/** Your computers, to go to one, or add another. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ComputersSheet(store: Store, on: Computer?, onPick: (Computer) -> Unit, onPair: () -> Unit, onClose: () -> Unit) {
    ModalBottomSheet(onDismissRequest = onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = tones.canvas) {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(bottom = 18.dp)) {
            Text("Your computers", fontSize = 21.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(start = 4.dp, bottom = 12.dp))
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                for (c in store.computers()) {
                    val look = Desks.of(c.id)
                    val (word, color) = connection(look)
                    Card(onClick = { onPick(c) }, color = if (c.id == on?.id) tones.raised else tones.card) {
                        Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                            IconTile(Glyphs.Laptop, color, 42.dp)
                            Spacer(Modifier.width(13.dp))
                            Column(Modifier.weight(1f)) {
                                Text(c.name, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(look.desk?.takeIf { look.problem == null }?.let { summarize(it) } ?: word, fontSize = 13.sp, color = tones.muted)
                            }
                            if (c.id == on?.id) Icon(Glyphs.Tick, "Here now", tint = tones.accent, modifier = Modifier.size(20.dp))
                        }
                    }
                }
                QuietButton("Add a computer", Modifier.fillMaxWidth(), icon = Glyphs.Plus, onClick = onPair)
            }
        }
    }
}

/** A line about a computer's sessions: who needs you first. */
fun summarize(desk: Desk): String {
    val all = desk.sessions
    val need = all.count { it.status == "blocked" }
    val busy = all.count { it.status == "working" }
    return when {
        need > 0 -> "$need need${if (need == 1) "s" else ""} you" + if (busy > 0) " · $busy working" else ""
        busy > 0 -> "$busy working"
        all.isEmpty() -> "Nothing running"
        else -> "${all.size} session${if (all.size == 1) "" else "s"}, all quiet"
    }
}

/** Asked for with the phone's own lock before anything shows. */
@Composable
fun LockScreen(onAsk: () -> Unit) {
    LaunchedEffect(Unit) { onAsk() }
    Column(Modifier.fillMaxSize().padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        ZendrLogo(104.dp)
        Spacer(Modifier.height(22.dp))
        Text("Zendr is locked", fontSize = 23.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(6.dp))
        Text("Your terminals open with this phone's own lock.", fontSize = 15.sp, color = tones.muted, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        Spacer(Modifier.height(26.dp))
        PrimaryButton("Unlock", Modifier.width(220.dp), icon = Glyphs.Lock, onClick = onAsk)
    }
}
