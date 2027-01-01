package dev.zendr.companion

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.util.Calendar
import java.util.Locale

/** How the chat is laid out: whose side a message is on, and what comes between them. */
object Talk {
    const val COORDINATOR = "coordinator"

    sealed class Line { abstract val key: String }
    data class Day(val name: String, override val key: String) : Line()
    /** [first]: the first of a run by the same one, which says who it is. */
    data class Bubble(val said: Said, val first: Boolean) : Line() { override val key get() = said.id }

    /** You, and the coordinator who speaks for you, are on the right. */
    fun right(m: Said) = m.mine || m.from == COORDINATOR

    fun name(m: Said) = if (m.mine) "You" else if (m.from == COORDINATOR) "Coordinator" else m.from

    fun to(m: Said): String? = m.to.filterNot { it == "*" }.joinToString(", ") { if (it == Said.ME) "you" else it }.ifEmpty { if (m.to.isEmpty()) null else "everyone" }

    /** With or about [who]; null: all of it. */
    fun only(all: List<Said>, who: String?) = if (who == null) all else all.filter { it.from == who || who in it.to }

    fun people(all: List<Said>, peers: List<Peer>): List<String> =
        (peers.map { it.name } + all.flatMap { listOf(it.from) + it.to }).filter { it != Said.ME && it != "*" && it != "?" }.distinct().sortedBy { if (it == COORDINATOR) "" else it.lowercase() }

    fun lines(all: List<Said>, now: Long = System.currentTimeMillis()): List<Line> {
        val out = mutableListOf<Line>()
        var day: String? = null
        var before: Said? = null
        for (m in all.sortedBy { it.at }) {
            val d = day(m.at, now)
            if (d != day) { out += Day(d, "day-$d"); before = null }
            day = d
            val b = before
            out += Bubble(m, b == null || b.from != m.from || b.to != m.to || m.at - b.at > 10 * 60_000)
            before = m
        }
        return out
    }

    fun day(at: Long, now: Long): String {
        fun midnight(t: Long) = Calendar.getInstance().apply { timeInMillis = t; set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0) }
        val days = Math.round((midnight(now).timeInMillis - midnight(at).timeInMillis) / 86_400_000.0)
        val c = midnight(at)
        return when {
            days <= 0L -> "Today"
            days == 1L -> "Yesterday"
            days < 7L -> c.getDisplayName(Calendar.DAY_OF_WEEK, Calendar.LONG, Locale.getDefault()).orEmpty()
            else -> "${c[Calendar.DAY_OF_MONTH]} ${c.getDisplayName(Calendar.MONTH, Calendar.LONG, Locale.getDefault())} ${c[Calendar.YEAR]}"
        }
    }

    fun time(at: Long): String = Calendar.getInstance().apply { timeInMillis = at }.let { String.format(Locale.US, "%02d:%02d", it[Calendar.HOUR_OF_DAY], it[Calendar.MINUTE]) }

    val KINDS = mapOf("question" to "Question", "reply" to "Reply", "review-request" to "Review", "status" to "Status", "handoff" to "Handoff")
}

/** A chat's own colours, as people know them. */
private class ChatTones(val ground: Color, val mine: Color, val theirs: Color, val ink: Color, val quiet: Color, val chip: Color, val names: List<Color>)

private val DarkChat = ChatTones(
    Color(0xFF0B141A), Color(0xFF005C4B), Color(0xFF202C33), Color(0xFFE9EDEF), Color(0xFF9DB0B8), Color(0xFF182229),
    listOf(0xFF53BDEB, 0xFFFF9F7A, 0xFFC4A1FF, 0xFF7BD88F, 0xFFFFB3D1, 0xFFE6C35C, 0xFF7FD4C8, 0xFFF2887F).map { Color(it) },
)
private val LightChat = ChatTones(
    Color(0xFFEFEAE2), Color(0xFFD9FDD3), Color(0xFFFFFFFF), Color(0xFF111B21), Color(0xFF5F6F78), Color(0xFFFFFFFF),
    listOf(0xFF027EB5, 0xFFC4532D, 0xFF7A4FD0, 0xFF1F7A37, 0xFFB8336A, 0xFF8A6500, 0xFF00796B, 0xFFC03A3A).map { Color(it) },
)
private val TICKS = Color(0xFF53BDEB)

private val chatTones @Composable get() = if (tones.dark) DarkChat else LightChat

private fun ChatTones.name(n: String) = names[n.fold(0) { h, c -> (h * 31 + c.code) and 0x7fffffff } % names.size]

/** What the sessions say to each other, as a chat you can join. */
@Composable
fun ChatScreen(store: Store, computer: String, onBack: () -> Unit) {
    val t = tones
    val c = chatTones
    val scope = rememberCoroutineScope()
    val snack = remember { SnackbarHostState() }
    val own = remember { store.computers().firstOrNull { it.id == computer } }
    val doer = remember { Doer(scope, snack, store, own) }
    val look = Desks.of(computer)
    val bridge = look.desk?.bridge
    var all by remember { mutableStateOf<List<Said>?>(null) }
    var who by remember { mutableStateOf<String?>(null) }
    var to by remember { mutableStateOf<String?>(null) }
    var text by remember { mutableStateOf("") }
    val list = rememberLazyListState()

    // Again whenever the computer says the chat changed.
    LaunchedEffect(bridge?.rev, look.problem) {
        if (own == null) return@LaunchedEffect
        runCatching { Api.chat(store, own) }.onSuccess { all = it; it.maxOfOrNull { m -> m.at }?.let { at -> store.setChatRead(computer, at) } }
            .onFailure { if (all == null) snack.showSnackbar(it.message ?: "Couldn't load the chat") }
    }
    val said = remember(all, who) { Talk.only(all.orEmpty(), who) }
    val lines = remember(said) { Talk.lines(said).asReversed() }
    val people = remember(all, bridge) { Talk.people(all.orEmpty(), bridge?.peers.orEmpty()) }
    val here = bridge?.peers.orEmpty().map { it.name }.distinct()
    LaunchedEffect(lines.firstOrNull()?.key) { if (list.firstVisibleItemIndex < 4) list.animateScrollToItem(0) }
    // Who it goes to: the one you look at, else the coordinator.
    val target = who?.takeIf { it in here } ?: to?.takeIf { it == EVERYONE || it in here } ?: here.firstOrNull { it == Talk.COORDINATOR } ?: here.firstOrNull()

    fun send() {
        val words = text.trim()
        val names = if (target == EVERYONE) here else listOfNotNull(target)
        if (words.isEmpty() || names.isEmpty()) return
        text = ""
        doer.run(failed = { text = words }) { Api.say(store, it, names, words) }
    }

    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize()) {
            Bar("Session chat", onBack = onBack, sub = {
                Text(
                    when (here.size) { 0 -> "No session is on the bridge now"; 1 -> "${here[0]} is here"; else -> "${here.size} sessions are here" },
                    fontSize = 12.5.sp, color = t.muted, maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            })
            if (people.size > 1) Row(Modifier.horizontalScroll(rememberScrollState()).padding(start = 14.dp, end = 14.dp, bottom = 10.dp), horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                for (p in listOf(null) + people) {
                    val on = who == p
                    Text(
                        if (p == null) "All" else if (p == Talk.COORDINATOR) "Coordinator" else p, fontSize = 13.5.sp, fontWeight = FontWeight.Medium, color = if (on) t.onFill else t.muted,
                        modifier = Modifier.press(CircleShape) { who = p }.background(if (on) t.fill else t.card).semantics { selected = on }.padding(horizontal = 14.dp, vertical = 8.dp),
                    )
                }
            }
            BoxWithConstraints(Modifier.weight(1f).fillMaxWidth().background(c.ground)) {
                val most = minOf(maxWidth * 0.84f, 460.dp)
                when {
                    all == null -> Column(Modifier.padding(16.dp).semantics { contentDescription = "Loading" }, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        listOf(0.6f to false, 0.45f to true, 0.7f to false, 0.5f to true).forEach { (w, mine) ->
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = if (mine) Arrangement.End else Arrangement.Start) { Bone(Modifier.fillMaxWidth(w).heightIn(min = 56.dp), RoundedCornerShape(14.dp)) }
                        }
                    }
                    lines.isEmpty() -> Empty("Nothing said yet", "When your sessions message each other over the session bridge, it shows here. You can write to them too.", Modifier.align(Alignment.Center), art = { IconTile(Glyphs.Talk, t.accent, 64.dp) })
                    else -> LazyColumn(state = list, reverseLayout = true, modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(horizontal = 12.dp, vertical = 12.dp)) {
                        items(lines, key = { it.key }) { line ->
                            when (line) {
                                is Talk.Day -> Box(Modifier.fillMaxWidth().padding(vertical = 10.dp), contentAlignment = Alignment.Center) {
                                    Text(line.name, fontSize = 12.5.sp, color = c.quiet, modifier = Modifier.background(c.chip, RoundedCornerShape(9.dp)).padding(horizontal = 12.dp, vertical = 5.dp))
                                }
                                is Talk.Bubble -> SaidBubble(line, c, Modifier.widthIn(max = most))
                            }
                        }
                    }
                }
            }
            // ------------------------------------------------ write to them
            Row(
                Modifier.fillMaxWidth().background(c.ground).imePadding().navigationBarsPadding().padding(start = 8.dp, end = 8.dp, top = 4.dp, bottom = 8.dp),
                verticalAlignment = Alignment.Bottom,
            ) {
                Column(Modifier.weight(1f).background(c.theirs, RoundedCornerShape(22.dp)).padding(horizontal = 16.dp, vertical = 11.dp)) {
                    var picking by remember { mutableStateOf(false) }
                    if (who == null && here.size > 1) Box {
                        Row(Modifier.clickable { picking = true }.semantics { contentDescription = "Who gets it" }.padding(bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text("To ", fontSize = 12.5.sp, color = c.quiet)
                            Text(target.orEmpty().let { if (it == EVERYONE) "everyone" else it }, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, color = c.name(target.orEmpty()))
                            Icon(Glyphs.Down, null, tint = c.quiet, modifier = Modifier.padding(start = 3.dp).size(14.dp))
                        }
                        DropdownMenu(picking, { picking = false }, shape = RoundedCornerShape(16.dp), containerColor = t.card) {
                            for (p in here + EVERYONE) DropdownMenuItem(
                                text = { Text(if (p == EVERYONE) "Everyone" else p, fontSize = 15.sp, color = t.text) },
                                leadingIcon = { Icon(if (p == EVERYONE) Glyphs.People else if (p == Talk.COORDINATOR) Glyphs.Crown else Glyphs.Bot, null, tint = t.muted, modifier = Modifier.size(18.dp)) },
                                onClick = { to = p; picking = false },
                            )
                        }
                    }
                    Box(Modifier.fillMaxWidth().heightIn(min = 22.dp), contentAlignment = Alignment.CenterStart) {
                        if (text.isEmpty()) Text(if (target == null) "No session to write to" else "Message", fontSize = 16.sp, color = c.quiet)
                        BasicTextField(
                            text, { text = it }, enabled = target != null, maxLines = 6, textStyle = TextStyle(color = c.ink, fontSize = 16.sp, lineHeight = 21.sp, fontFamily = Sans), cursorBrush = SolidColor(TICKS),
                            keyboardOptions = KeyboardOptions(KeyboardCapitalization.Sentences, imeAction = ImeAction.Send), keyboardActions = KeyboardActions(onSend = { send() }),
                            modifier = Modifier.fillMaxWidth().semantics { contentDescription = "Message the sessions" },
                        )
                    }
                }
                Spacer(Modifier.width(7.dp))
                val ready = text.isNotBlank() && target != null
                Box(
                    Modifier.size(46.dp).press(CircleShape, ready, "Send") { send() }.background(if (ready) Color(0xFF00A884) else c.theirs).semantics { contentDescription = "Send" },
                    contentAlignment = Alignment.Center,
                ) { Icon(Glyphs.Send, null, tint = if (ready) Color.White else c.quiet, modifier = Modifier.size(21.dp)) }
            }
        }
        SnackbarHost(snack, Modifier.align(Alignment.BottomCenter).imePadding().padding(bottom = 90.dp))
    }
}

private const val EVERYONE = "*"

@Composable
private fun SaidBubble(b: Talk.Bubble, c: ChatTones, most: Modifier) {
    val m = b.said
    val right = Talk.right(m)
    var whole by remember { mutableStateOf(false) }
    var long by remember { mutableStateOf(false) }
    val round = 15.dp
    val tail = if (b.first) 4.dp else round
    Row(Modifier.fillMaxWidth().padding(top = if (b.first) 8.dp else 2.dp), horizontalArrangement = if (right) Arrangement.End else Arrangement.Start) {
        Column(
            most.background(if (right) c.mine else c.theirs, RoundedCornerShape(if (right) round else tail, if (right) tail else round, round, round)).padding(start = 12.dp, end = 12.dp, top = 8.dp, bottom = 7.dp),
        ) {
            if (b.first) Row(Modifier.padding(bottom = 3.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(Talk.name(m), fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = c.name(m.from), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                Talk.to(m)?.let {
                    Icon(Glyphs.KeyRight, "to", tint = c.quiet, modifier = Modifier.padding(horizontal = 4.dp).size(12.dp))
                    Text(it, fontSize = 13.sp, color = c.quiet, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                }
            }
            SelectionContainer {
                Text(m.text, fontSize = 15.sp, lineHeight = 20.sp, color = c.ink, maxLines = if (whole) Int.MAX_VALUE else 14, overflow = TextOverflow.Ellipsis, onTextLayout = { if (it.hasVisualOverflow) long = true })
            }
            if (long && !whole) Text("Read more", fontSize = 14.sp, fontWeight = FontWeight.Medium, color = TICKS, modifier = Modifier.clickable { whole = true }.padding(vertical = 4.dp))
            Row(Modifier.align(Alignment.End).padding(top = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                Talk.KINDS[m.kind]?.let { Text("$it  ", fontSize = 11.5.sp, color = c.quiet) }
                Text(Talk.time(m.at), fontSize = 11.5.sp, color = c.quiet)
                if (right) Icon(Glyphs.Ticks, "Sent", tint = TICKS, modifier = Modifier.padding(start = 4.dp).size(15.dp))
            }
        }
    }
}

/** The way into it from the hub: who spoke last, and whether you've read it. */
@Composable
fun ChatCard(store: Store, computer: String, bridge: Bridge, modifier: Modifier = Modifier, onOpen: () -> Unit) {
    val t = tones
    val last = bridge.last
    val fresh = last != null && !last.mine && last.at > store.chatRead(computer)
    Card(modifier, onClick = onOpen) {
        Row(Modifier.padding(horizontal = 14.dp, vertical = 13.dp), verticalAlignment = Alignment.CenterVertically) {
            IconTile(Glyphs.Talk, Color(0xFF00A884), 40.dp)
            Spacer(Modifier.width(13.dp))
            Column(Modifier.weight(1f)) {
                Text("Session chat", fontSize = 15.5.sp, fontWeight = FontWeight.SemiBold)
                Text(
                    if (last == null) "What your sessions say to each other." else "${Talk.name(last)}: ${last.text.replace('\n', ' ')}",
                    fontSize = 13.5.sp, color = if (fresh) t.text else t.muted, maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            }
            Spacer(Modifier.width(10.dp))
            Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (last != null) Text(clock(last.at), fontSize = 12.sp, color = if (fresh) Color(0xFF00A884) else t.dim)
                if (fresh) Box(Modifier.size(10.dp).background(Color(0xFF00A884), CircleShape).semantics { contentDescription = "New messages" })
            }
        }
    }
}
