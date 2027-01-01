package dev.zendr.companion

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import java.util.Calendar
import java.util.Locale

/** The hub: the coordinator to talk to, every agent and what it's on, and what's queued for them. */
@Composable
fun HubPlace(doer: Doer, look: Look, onSwitch: () -> Unit, onPair: () -> Unit, onChat: () -> Unit, onOpen: (Session) -> Unit) {
    val t = tones
    val desk = look.desk
    val computer = doer.computer
    var queueFor by remember { mutableStateOf<Session?>(null) }
    Column(Modifier.fillMaxSize().imePadding()) {
        Bar("Hub", sub = { ComputerLine(computer, look, onSwitch) })
        when {
            computer == null -> Empty("Nothing to run yet", "Add a computer and its agents meet here.", Modifier.padding(top = 60.dp), art = { HubArt() }) {
                Spacer(Modifier.height(22.dp))
                PrimaryButton("Add a computer", Modifier.fillMaxWidth(), icon = Glyphs.Scan, onClick = onPair)
            }
            look.problem != null && desk == null -> ProblemView(look.problem, computer.name, look.error, onRetry = { Desks.refresh(doer.store, computer.id) }, onPair = onPair, onBack = onSwitch)
            desk == null -> SessionBones()
            !desk.live -> Empty("The hub needs a newer Zendr", "Update Zendr on ${computer.name}: then you can message its coordinator and queue work from here.", Modifier.padding(top = 40.dp), art = { HubArt() })
            else -> {
                val agents = desk.sessions.filter { it.app != null }
                val order = listOf("blocked", "working", "done")
                val sorted = agents.sortedBy { a -> order.indexOf(a.status).let { if (it < 0) 9 else it } }
                LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(start = 14.dp, end = 14.dp, top = 4.dp, bottom = 24.dp)) {
                    item(key = "coordinator") { Coordinator(doer, desk, onOpen) }
                    desk.bridge?.takeIf { it.peers.isNotEmpty() || it.last != null }?.let { b ->
                        item(key = "chat") { ChatCard(doer.store, computer.id, b, Modifier.padding(top = 10.dp), onChat) }
                    }
                    item(key = "agents") { Title("Agents", count = agents.size.takeIf { it > 0 }) }
                    if (sorted.isEmpty()) item(key = "none") {
                        Card { Text("No agent runs on ${computer.name}. Start one under Sessions, or ask the coordinator to.", fontSize = 14.5.sp, lineHeight = 20.sp, color = t.muted, modifier = Modifier.padding(16.dp)) }
                    }
                    items(sorted, key = { "a-" + it.terminal }) { s ->
                        val space = desk.yours.first { it.sessions.contains(s) }
                        if (s.status == "blocked") WaitingCard(doer, desk, s, space, Modifier.padding(bottom = 8.dp).animateItem(), onOpen)
                        else AgentCard(doer, desk, s, space, Modifier.padding(bottom = 8.dp).animateItem(), onOpen) { queueFor = s }
                    }
                }
            }
        }
    }
    queueFor?.let { s -> QueueDialog(doer, s) { queueFor = null } }
}

/** Runs the others: what it's on, and where you tell it what you want. */
@Composable
private fun Coordinator(doer: Doer, desk: Desk, onOpen: (Session) -> Unit) {
    val t = tones
    val own = desk.coordinator
    val me = own?.let { desk.session(it) }
    var text by remember { mutableStateOf("") }
    var starting by remember { mutableStateOf(false) }
    var sent by remember { mutableStateOf<String?>(null) }
    var focused by remember { mutableStateOf(false) }
    LaunchedEffect(own) { if (own != null) starting = false }
    LaunchedEffect(sent) { if (sent != null) { delay(6000); sent = null } }

    Column(
        Modifier.fillMaxWidth().background(t.card, RoundedCornerShape(22.dp)).border(1.dp, if (focused) t.accent.copy(alpha = 0.8f) else t.line, RoundedCornerShape(22.dp)).padding(16.dp).animateContentSize(),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            HubArt(72.dp, busy = me?.status == "working")
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f)) {
                Text("Coordinator", fontSize = 18.sp, fontWeight = FontWeight.Bold)
                Text(
                    when {
                        own == null && starting -> "Starting on ${doer.computer?.name}…"
                        own == null -> "Knows all your agents. Start it, then tell it what you want done."
                        else -> desk.says[own] ?: when (me?.status) { "working" -> "Working on it"; "blocked" -> "Has a question for you"; else -> "Ready when you are" }
                    },
                    fontSize = 14.sp, lineHeight = 19.sp, color = t.muted, maxLines = 4, overflow = TextOverflow.Ellipsis,
                )
            }
            if (me != null) StatusPill(me.status)
        }
        if (own == null) {
            Spacer(Modifier.height(14.dp))
            PrimaryButton(if (starting) "Starting…" else "Start the coordinator", Modifier.fillMaxWidth(), busy = starting) {
                starting = true
                doer.run(failed = { starting = false }) { Api.coordinator(doer.store, it) }
            }
            return@Column
        }
        if (me != null) desk.answers(me).takeIf { it.isNotEmpty() }?.let { answers ->
            AnswerChips(answers, Modifier.padding(top = 13.dp)) { a -> doer.run { Api.answer(doer.store, it, own, a) } }
        }
        Spacer(Modifier.height(14.dp))
        fun send() {
            val said = text.trim()
            if (said.isEmpty()) return
            text = ""
            doer.run(failed = { text = said }) { Api.send(doer.store, it, own, said); sent = said }
        }
        Row(
            Modifier.fillMaxWidth().background(if (t.dark) t.canvas else t.raised, RoundedCornerShape(16.dp)).padding(start = 15.dp, end = 6.dp, top = 6.dp, bottom = 6.dp),
            verticalAlignment = Alignment.Bottom,
        ) {
            Box(Modifier.weight(1f).heightIn(min = 42.dp).padding(vertical = 10.dp), contentAlignment = Alignment.CenterStart) {
                if (text.isEmpty()) Text("What do you want done?", color = t.dim, fontSize = 15.5.sp)
                BasicTextField(
                    text, { text = it }, maxLines = 6, textStyle = TextStyle(color = t.text, fontSize = 15.5.sp, lineHeight = 21.sp, fontFamily = Sans), cursorBrush = SolidColor(t.accent),
                    keyboardOptions = KeyboardOptions(KeyboardCapitalization.Sentences, imeAction = ImeAction.Send), keyboardActions = KeyboardActions(onSend = { send() }),
                    modifier = Modifier.fillMaxWidth().onFocusChanged { focused = it.isFocused }.semantics { contentDescription = "Message the coordinator" },
                )
            }
            val ready = text.isNotBlank()
            Box(
                Modifier.size(42.dp).press(CONTROL, ready, "Send") { send() }.background(if (ready) t.fill else t.raised).semantics { contentDescription = "Send" },
                contentAlignment = Alignment.Center,
            ) { Icon(Glyphs.Send, null, tint = if (ready) t.onFill else t.dim, modifier = Modifier.size(20.dp)) }
        }
        AnimatedVisibility(sent != null) {
            Row(Modifier.padding(top = 10.dp, start = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(Glyphs.Tick, null, tint = t.done, modifier = Modifier.size(15.dp))
                Text("  Sent: ${sent.orEmpty()}", fontSize = 13.sp, color = t.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        if (me != null) Text(
            "Open its session", fontSize = 13.5.sp, fontWeight = FontWeight.Medium, color = t.accent,
            modifier = Modifier.padding(top = 6.dp).clickable { onOpen(me.copy(title = "Coordinator")) }.padding(horizontal = 4.dp, vertical = 8.dp),
        )
    }
}

/** One agent: what it's on, and what waits for it. */
@Composable
private fun AgentCard(doer: Doer, desk: Desk, s: Session, space: Space, modifier: Modifier, onOpen: (Session) -> Unit, onQueue: () -> Unit) {
    val t = tones
    val waiting = desk.queue?.get(s.terminal).orEmpty()
    Card(modifier.animateContentSize(), onClick = { onOpen(s) }) {
        Row(Modifier.padding(start = 14.dp, end = 14.dp, top = 13.dp, bottom = 11.dp), verticalAlignment = Alignment.CenterVertically) {
            AppBadge(s.app, 38.dp, s.status)
            Spacer(Modifier.width(13.dp))
            Column(Modifier.weight(1f)) {
                Text(s.title, fontSize = 15.5.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(listOfNotNull(space.name, s.doing).joinToString(" · "), fontSize = 13.sp, color = t.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Spacer(Modifier.width(8.dp))
            Text(statusLabel(s.status), fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, color = t.status(s.status))
        }
        desk.says[s.terminal]?.let {
            Text(it, fontSize = 14.sp, lineHeight = 19.sp, color = t.muted, maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 14.dp, end = 14.dp, bottom = 11.dp))
        }
        if (desk.queue != null) {
            for (q in waiting) QueuedRow(q) { doer.run { Api.unqueue(doer.store, it, s.terminal, q.id) } }
            Line(0.dp)
            Row(Modifier.clickable(onClick = onQueue).fillMaxWidth().padding(horizontal = 14.dp, vertical = 11.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(Glyphs.Stack, null, tint = t.accent, modifier = Modifier.size(17.dp))
                Text(if (waiting.isEmpty()) "Queue something for after this" else "Queue another", fontSize = 14.sp, color = t.accent, fontWeight = FontWeight.Medium, modifier = Modifier.padding(start = 9.dp))
            }
        }
    }
}

/** Something waiting for an agent, and the way to take it back. */
@Composable
fun QueuedRow(q: Queued, onRemove: () -> Unit) {
    val t = tones
    Row(Modifier.padding(start = 14.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(if (q.at != null) Glyphs.Clock else Glyphs.Stack, null, tint = if (q.failed) t.blocked else t.dim, modifier = Modifier.size(15.dp))
        Text(
            q.text, fontSize = 13.5.sp, color = if (q.failed) t.blocked else t.text, maxLines = 2, overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f).padding(horizontal = 9.dp),
        )
        if (q.at != null) Text(clock(q.at), fontSize = 12.5.sp, color = t.dim)
        IconAction(Glyphs.Cross, "Take back: ${q.text}", t.dim, onRemove)
    }
}

/** "18:30", or with its day when it isn't today. */
fun clock(at: Long): String {
    val c = Calendar.getInstance().apply { timeInMillis = at }
    val today = Calendar.getInstance()
    val time = String.format(Locale.US, "%02d:%02d", c[Calendar.HOUR_OF_DAY], c[Calendar.MINUTE])
    return if (c[Calendar.DAY_OF_YEAR] == today[Calendar.DAY_OF_YEAR] && c[Calendar.YEAR] == today[Calendar.YEAR]) time
    else "${c.getDisplayName(Calendar.DAY_OF_WEEK, Calendar.SHORT, Locale.getDefault())} $time"
}

/** What an agent should do next, sent when it's free: right after, or not before a while. */
@Composable
fun QueueDialog(doer: Doer, s: Session, first: String = "", onClose: () -> Unit) {
    val t = tones
    var text by remember { mutableStateOf(first) }
    var later by remember { mutableStateOf("0") }
    Dialog(
        "Queue for ${s.title}", onClose, sure = "Queue it", enabled = text.isNotBlank(),
        onSure = {
            val at = later.toLong().takeIf { it > 0 }?.let { System.currentTimeMillis() + it * 60_000 }
            doer.run("Queued. ${s.title} gets it ${if (at == null) "when it's free" else "at ${clock(at)}, once it's free"}.") { Api.queue(doer.store, it, s, text.trim(), at) }
            onClose()
        },
    ) {
        Text("It's sent when ${s.title} finishes what it's on, even with this app closed.", fontSize = 14.sp, lineHeight = 19.sp, color = t.muted)
        Spacer(Modifier.height(14.dp))
        Box(Modifier.fillMaxWidth().background(t.raised, CONTROL).padding(13.dp).heightIn(min = 66.dp)) {
            if (text.isEmpty()) Text("Then run the tests and fix what fails", color = t.dim, fontSize = 15.sp)
            BasicTextField(
                text, { text = it }, maxLines = 8, textStyle = TextStyle(color = t.text, fontSize = 15.sp, lineHeight = 21.sp, fontFamily = Sans), cursorBrush = SolidColor(t.accent),
                keyboardOptions = KeyboardOptions(KeyboardCapitalization.Sentences), modifier = Modifier.fillMaxWidth().semantics { contentDescription = "What to queue" },
            )
        }
        Spacer(Modifier.height(12.dp))
        Text("Not before", fontSize = 13.sp, color = t.muted, modifier = Modifier.padding(bottom = 6.dp))
        Segments(listOf("0" to "Any time", "30" to "30 min", "60" to "1 hour", "180" to "3 hours"), later, color = t.raised.let { if (t.dark) Color.White.copy(alpha = 0.16f) else Color.White }, ink = t.text) { later = it }
    }
}
