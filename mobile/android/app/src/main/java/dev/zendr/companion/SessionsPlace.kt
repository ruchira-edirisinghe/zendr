package dev.zendr.companion

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.shrinkVertically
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private enum class Filter(val label: String, val status: String?) { All("All", null), Need("Needs you", "blocked"), Working("Working", "working"), Done("Done", "done") }

/** Everything that runs on the computer you're on: who needs you first, then your spaces with their sessions under them. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SessionsPlace(doer: Doer, look: Look, onSwitch: () -> Unit, onPair: () -> Unit, onOpen: (Session) -> Unit, onStarted: (Screen) -> Unit) {
    val store = doer.store
    val computer = doer.computer
    val desk = look.desk
    val scope = rememberCoroutineScope()
    var filter by remember { mutableStateOf(Filter.All) }
    var search by remember { mutableStateOf<String?>(null) }
    var folded by remember { mutableStateOf(store.folded) }
    var starting by remember { mutableStateOf<String?>(null) }
    var help by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    val list = rememberLazyListState()
    val up by remember { derivedStateOf { list.firstVisibleItemIndex > 0 } }

    val all = desk?.sessions.orEmpty()
    fun keep(s: Session, space: Space): Boolean {
        if (filter != Filter.All && s.status != filter.status) return false
        val q = search?.trim().orEmpty()
        return q.isEmpty() || listOfNotNull(s.title, s.doing, s.tab, space.name, appName(s.app)).any { it.contains(q, ignoreCase = true) }
    }

    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize()) {
            Bar("Sessions", sub = { ComputerLine(computer, look, onSwitch) }) {
                if (all.isNotEmpty()) IconAction(if (search == null) Glyphs.Search else Glyphs.Cross, if (search == null) "Search" else "Close the search") { search = if (search == null) "" else null }
            }
            AnimatedVisibility(search != null, enter = expandVertically() + fadeIn(), exit = shrinkVertically() + fadeOut()) {
                SearchField(search.orEmpty(), { search = it }, Modifier.padding(horizontal = 14.dp).padding(bottom = 6.dp))
            }
            when {
                computer == null -> Welcome(onPair)
                look.problem != null && desk == null -> ProblemView(
                    look.problem, computer.name, look.error, onRetry = { Desks.refresh(store, computer.id) }, onHelp = { help = true }, onPair = onPair, onBack = onSwitch,
                )
                desk == null -> SessionBones()
                else -> PullToRefreshBox(
                    isRefreshing = refreshing, modifier = Modifier.fillMaxSize(),
                    onRefresh = { scope.launch { refreshing = true; Desks.refresh(store, computer.id); delay(700); refreshing = false } },
                ) {
                    val spaces = desk.yours.map { it to it.sessions.filter { s -> keep(s, it) } }.filter { it.second.isNotEmpty() || (filter == Filter.All && search.isNullOrBlank()) }
                    val waiting = if (filter == Filter.All && search.isNullOrBlank()) all.filter { it.status == "blocked" } else emptyList()
                    LazyColumn(
                        Modifier.fillMaxSize(), list, contentPadding = PaddingValues(start = 14.dp, end = 14.dp, top = 4.dp, bottom = 96.dp), verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        if (look.problem != null) item(key = "lost") {
                            Notice("Lost the connection. Trying ${computer.name} again…", tones.working, "Help") { help = true }
                        }
                        if (!desk.live) item(key = "old") {
                            Notice("Zendr on ${computer.name} is older than this app. Update it there to answer from here, start sessions and use the hub.", tones.working)
                        }
                        if (all.isNotEmpty()) item(key = "filters") {
                            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                items(Filter.entries.filter { f -> f == Filter.All || filter == f || all.any { it.status == f.status } }, key = { it }) { f ->
                                    FilterPill(f, if (f == Filter.All) all.size else all.count { it.status == f.status }, filter == f) { filter = f }
                                }
                            }
                        }
                        items(waiting, key = { "w-" + it.terminal }) { s ->
                            WaitingCard(doer, desk, s, desk.yours.first { it.sessions.contains(s) }, Modifier.animateItem(), onOpen)
                        }
                        items(spaces, key = { "s-" + it.first.id }) { (space, sessions) ->
                            val key = "${computer.id}/${space.id}"
                            SpaceCard(
                                desk, space, sessions, folded = key in folded && search.isNullOrBlank(), modifier = Modifier.animateItem(),
                                onFold = { folded = if (key in folded) folded - key else folded + key; store.folded = folded },
                                onNew = if (desk.live) ({ starting = space.id }) else null, onOpen = onOpen,
                            )
                        }
                        if (all.isEmpty() && desk.yours.isEmpty()) item(key = "empty") {
                            Empty("Nothing runs there right now", "Start a terminal or an agent from here, or in Zendr on ${computer.name}.", Modifier.fillParentMaxSize(0.8f), art = { IdleArt() })
                        } else if (spaces.isEmpty()) item(key = "none") {
                            Empty("Nothing like that", if (search.isNullOrBlank()) "No session is in that state right now." else "No session has “${search?.trim()}” in it.", art = { IdleArt(130.dp) })
                        }
                    }
                }
            }
        }
        AnimatedVisibility(
            desk?.live == true && look.problem == null && search == null, enter = scaleIn() + fadeIn(), exit = scaleOut() + fadeOut(),
            modifier = Modifier.align(Alignment.BottomEnd).padding(16.dp),
        ) {
            Row(
                Modifier.press(RoundedCornerShape(18.dp), label = "New session") { starting = "" }.background(tones.fill).animateContentSize()
                    .heightIn(min = 56.dp).padding(horizontal = 18.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Glyphs.Plus, if (up) "New session" else null, tint = tones.onFill, modifier = Modifier.size(22.dp))
                if (!up) Text("New session", color = tones.onFill, fontSize = 15.5.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(start = 9.dp))
            }
        }
    }

    starting?.let { space ->
        if (desk != null) NewSessionSheet(doer, desk, space.ifEmpty { null }, onStarted = { starting = null; onStarted(it) }) { starting = null }
    }
    if (help && computer != null) ConnectionHelp(computer.name, computer.node != null, onRetry = { help = false; Desks.refresh(store, computer.id) }, onClose = { help = false })
}

/** Before the first computer: what this is, and the way in. */
@Composable
private fun Welcome(onPair: () -> Unit) {
    Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
        Empty(
            "Your terminals, wherever you are",
            "Add the computer Zendr runs on. The two then find each other over any Wi-Fi or mobile data: no VPN, no account.",
            art = { LinkArt() },
        ) {
            Spacer(Modifier.height(24.dp))
            PrimaryButton("Add a computer", Modifier.fillMaxWidth(), icon = Glyphs.Scan, onClick = onPair)
        }
    }
}

@Composable
private fun SearchField(value: String, onChange: (String) -> Unit, modifier: Modifier = Modifier) {
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
    Row(modifier.fillMaxWidth().background(tones.card, CONTROL).padding(horizontal = 14.dp).height(46.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(Glyphs.Search, null, tint = tones.dim, modifier = Modifier.size(18.dp))
        Spacer(Modifier.width(11.dp))
        Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
            if (value.isEmpty()) Text("A session, a space, what it's on", color = tones.dim, fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            BasicTextField(
                value, onChange, singleLine = true, textStyle = TextStyle(color = tones.text, fontSize = 15.sp, fontFamily = Sans), cursorBrush = SolidColor(tones.accent),
                modifier = Modifier.fillMaxWidth().focusRequester(focus).semantics { contentDescription = "Search" },
            )
        }
    }
}

@Composable
private fun FilterPill(f: Filter, n: Int, on: Boolean, onClick: () -> Unit) {
    val t = tones
    val c = if (f == Filter.All) t.accent else t.status(f.status)
    Row(
        Modifier.press(RoundedCornerShape(50), onClick = onClick).background(if (on) c.copy(alpha = 0.18f) else t.card)
            .border(1.dp, if (on) c.copy(alpha = 0.5f) else Color.Transparent, RoundedCornerShape(50)).heightIn(min = 38.dp).padding(horizontal = 13.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (f != Filter.All) { StatusDot(f.status, 7.dp); Spacer(Modifier.width(7.dp)) }
        Text(f.label, fontSize = 14.sp, fontWeight = FontWeight.Medium, color = if (on) c else t.text)
        Spacer(Modifier.width(7.dp))
        Text("$n", fontSize = 13.sp, color = if (on) c else t.dim)
    }
}

/** An agent that waits for you: what it asks, and its answers to give right here. */
@Composable
fun WaitingCard(doer: Doer, desk: Desk, s: Session, space: Space, modifier: Modifier = Modifier, onOpen: (Session) -> Unit) {
    val t = tones
    val view = LocalView.current
    val answers = desk.answers(s)
    // Given once: its buttons go, until the computer says what it's on next.
    var given by remember(answers, desk.says[s.terminal]) { mutableStateOf<Answer?>(null) }
    Column(
        modifier.fillMaxWidth().press(CARD, label = "Open ${s.title}") { onOpen(s) }.background(t.card).border(1.dp, t.blocked.copy(alpha = 0.34f), CARD).padding(14.dp).animateContentSize(),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            AppBadge(s.app, status = s.status)
            Spacer(Modifier.width(13.dp))
            Column(Modifier.weight(1f)) {
                Text(s.title, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(listOfNotNull(space.name, s.doing).joinToString(" · "), fontSize = 13.sp, color = t.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Spacer(Modifier.width(8.dp))
            Text("Needs you", fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold, color = t.blocked)
        }
        desk.says[s.terminal]?.let {
            Text(it, fontSize = 14.5.sp, lineHeight = 20.sp, color = t.text, maxLines = 4, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 11.dp))
        }
        val sent = given
        if (sent != null) Row(Modifier.padding(top = 12.dp).heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically) {
            Turner(t.accent)
            Spacer(Modifier.width(8.dp))
            Text("Said “${sent.label}”", fontSize = 14.sp, color = t.muted)
        } else if (answers.isNotEmpty()) AnswerChips(answers, Modifier.padding(top = 12.dp)) { a ->
            view.tap(doer.store)
            given = a
            doer.run(failed = { given = null }) { Api.keys(doer.store, it, s.terminal, listOf(a.key)) }
        }
    }
}

/** A space with its sessions hanging from it, as in the sidebar on the computer. */
@Composable
private fun SpaceCard(desk: Desk, space: Space, sessions: List<Session>, folded: Boolean, modifier: Modifier, onFold: () -> Unit, onNew: (() -> Unit)?, onOpen: (Session) -> Unit) {
    val t = tones
    val color = t.hue(desk.spaceColors[space.id], space.name)
    val turn by animateFloatAsState(if (folded) -90f else 0f, label = "fold")
    Card(modifier) {
        Row(Modifier.clickable(onClickLabel = if (folded) "Unfold" else "Fold", onClick = onFold).fillMaxWidth().padding(start = 14.dp, end = 6.dp, top = 6.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            SpaceAvatar(space.name, color)
            Spacer(Modifier.width(11.dp))
            Column(Modifier.weight(1f)) {
                Text(space.name, fontSize = 15.5.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (space.machine != null) Text("on ${space.machine}", fontSize = 12.sp, color = t.dim)
            }
            if (folded) sessions.count { it.status == "blocked" }.takeIf { it > 0 }?.let { Count(it); Spacer(Modifier.width(6.dp)) }
            Text("${sessions.size}", fontSize = 13.sp, color = t.dim)
            Icon(Glyphs.Down, null, tint = t.dim, modifier = Modifier.padding(horizontal = 8.dp).size(17.dp).rotate(turn))
            if (onNew != null) IconAction(Glyphs.Plus, "New session in ${space.name}", t.muted, onNew)
        }
        AnimatedVisibility(!folded, enter = expandVertically() + fadeIn(), exit = shrinkVertically() + fadeOut()) {
            Column(Modifier.padding(bottom = 6.dp)) {
                if (sessions.isEmpty()) Text("Nothing open here", fontSize = 13.5.sp, color = t.dim, modifier = Modifier.padding(start = 55.dp, bottom = 10.dp))
                sessions.forEachIndexed { i, s -> Branch(desk, s, color, last = i == sessions.lastIndex, onOpen) }
            }
        }
    }
}

@Composable
private fun Branch(desk: Desk, s: Session, color: Color, last: Boolean, onOpen: (Session) -> Unit) {
    val t = tones
    Row(
        Modifier.clickable { onOpen(s) }.fillMaxWidth().heightIn(min = 58.dp)
            .drawBehind {
                // The trunk down from the space, and this one's branch off it.
                val x = 29.dp.toPx()
                val mid = size.height / 2
                val r = 9.dp.toPx()
                val c = color.copy(alpha = 0.38f)
                val w = 1.6.dp.toPx()
                drawLine(c, Offset(x, 0f), Offset(x, if (last) mid - r else size.height), w)
                drawArc(c, 90f, 90f, false, Offset(x, mid - 2 * r), Size(2 * r, 2 * r), style = Stroke(w))
                drawLine(c, Offset(x + r, mid), Offset(x + r + 6.dp.toPx(), mid), w)
            }
            .padding(start = 52.dp, end = 14.dp, top = 8.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        AppBadge(s.app, 34.dp, s.status)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(s.title, fontSize = 15.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val under = desk.says[s.terminal]?.takeIf { s.app != null } ?: s.doing ?: s.tab.takeIf { it.isNotEmpty() && !it.all(Char::isDigit) && it != s.title }
            if (under != null) Text(under, fontSize = 13.sp, color = t.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (s.app != null && s.status != null) {
            Spacer(Modifier.width(10.dp))
            Text(statusLabel(s.status), fontSize = 12.5.sp, fontWeight = FontWeight.Medium, color = t.status(s.status))
        }
    }
}

/** While the first look is on its way. */
@Composable
fun SessionBones() {
    Column(Modifier.padding(horizontal = 14.dp).semantics { contentDescription = "Loading" }, verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { listOf(74, 112, 96).forEach { Bone(Modifier.size(it.dp, 38.dp), RoundedCornerShape(50)) } }
        for (rows in listOf(3, 2)) Card {
            Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                Bone(Modifier.size(30.dp), RoundedCornerShape(9.dp))
                Spacer(Modifier.width(11.dp))
                Bone(Modifier.size(132.dp, 14.dp))
            }
            repeat(rows) { i ->
                Row(Modifier.padding(start = 52.dp, end = 14.dp, top = 9.dp, bottom = 13.dp), verticalAlignment = Alignment.CenterVertically) {
                    Bone(Modifier.size(34.dp), RoundedCornerShape(10.dp))
                    Spacer(Modifier.width(12.dp))
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Bone(Modifier.size((120 + i * 22).dp, 13.dp))
                        Bone(Modifier.size((190 - i * 30).dp, 11.dp))
                    }
                }
            }
        }
    }
}
