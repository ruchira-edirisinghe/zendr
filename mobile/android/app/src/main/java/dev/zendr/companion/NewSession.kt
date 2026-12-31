package dev.zendr.companion

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** A terminal or an agent, started on the computer: where, what, and for Claude Code how. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NewSessionSheet(doer: Doer, desk: Desk, space: String?, onStarted: (Screen) -> Unit, onClose: () -> Unit) {
    ModalBottomSheet(onDismissRequest = onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = tones.canvas) {
        NewSession(doer, desk, space, onStarted)
    }
}

@Composable
fun NewSession(doer: Doer, desk: Desk, space: String?, onStarted: (Screen) -> Unit) {
    val t = tones
    val spaces = desk.yours
    var where by remember { mutableStateOf(space ?: (spaces.firstOrNull { it.active } ?: spaces.firstOrNull())?.id) }
    // An agent's key; null for a plain terminal.
    var what by remember { mutableStateOf(desk.agents.firstOrNull { it.key == "claude" }?.key) }
    // As set on the computer, until you change it here (which changes it there too).
    var team by remember { mutableStateOf(desk.team) }
    var skip by remember { mutableStateOf(desk.skip) }
    var busy by remember { mutableStateOf(false) }
    var wrong by remember { mutableStateOf<String?>(null) }
    fun keep() = doer.run { Api.launch(doer.store, it, team, skip) }

    Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 18.dp).padding(bottom = 20.dp)) {
        Text("New session", fontSize = 21.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(bottom = 2.dp))
        if (spaces.isNotEmpty()) {
            Title("Where")
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (s in spaces) {
                    val on = s.id == where
                    val c = t.hue(desk.spaceColors[s.id], s.name)
                    Row(
                        Modifier.press(CONTROL) { where = s.id }.background(if (on) c.copy(alpha = 0.16f) else t.card).border(1.dp, if (on) c.copy(alpha = 0.55f) else t.card, CONTROL)
                            .semantics { role = Role.RadioButton; selected = on }.heightIn(min = 46.dp).padding(start = 9.dp, end = 14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        SpaceAvatar(s.name, c, 27.dp)
                        Spacer(Modifier.width(9.dp))
                        Text(s.name, fontSize = 14.5.sp, fontWeight = FontWeight.Medium, maxLines = 1)
                    }
                }
            }
        }
        Title("What")
        val offers: List<Offer?> = listOf<Offer?>(null) + desk.agents
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (pair in offers.chunked(2)) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (o in pair) {
                    val on = o?.key == what
                    val edge by animateColorAsState(if (on) t.fill else t.card, label = "offer")
                    Row(
                        Modifier.weight(1f).press(CONTROL) { what = o?.key; wrong = null }.background(t.card).border(1.6.dp, edge, CONTROL)
                            .semantics { role = Role.RadioButton; selected = on }.heightIn(min = 58.dp).padding(horizontal = 11.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        AppBadge(o?.key, 32.dp)
                        Spacer(Modifier.width(10.dp))
                        Text(o?.name ?: "Terminal", fontSize = 14.5.sp, fontWeight = FontWeight.Medium, maxLines = 2, lineHeight = 18.sp, overflow = TextOverflow.Ellipsis)
                    }
                }
                if (pair.size == 1) Spacer(Modifier.weight(1f))
            }
        }
        AnimatedVisibility(what == "claude") {
            Column {
                Title("Which Claude")
                Segments(listOf("claude" to "Claude", "tclaude" to "TeamClaude"), if (team) "tclaude" else "claude") { team = it == "tclaude"; keep() }
                Spacer(Modifier.height(10.dp))
                // Its own look on purpose: this one is about safety.
                Card(color = if (skip) t.working.copy(alpha = 0.13f) else t.card) {
                    ToggleRow(
                        "Skip asking", if (skip) "It runs commands and changes files without asking you." else "It asks before it runs commands or changes files.",
                        if (skip) Glyphs.Alert else Glyphs.Chat, if (skip) t.working else t.done, skip,
                    ) { skip = it; keep() }
                }
                Text(
                    (if (team) "tclaude" else "claude") + if (skip) " --dangerously-skip-permissions" else "",
                    fontFamily = Mono, fontSize = 12.sp, color = t.dim, modifier = Modifier.padding(start = 6.dp, top = 9.dp),
                )
            }
        }
        wrong?.let { Spacer(Modifier.height(14.dp)); Notice(it) }
        Spacer(Modifier.height(20.dp))
        val name = desk.agents.firstOrNull { it.key == what }?.name ?: "Terminal"
        val c = doer.computer
        PrimaryButton(if (busy) "Starting…" else if (what == null) "Open a terminal" else "Start $name", Modifier.fillMaxWidth(), busy = busy) {
            if (c == null || busy) return@PrimaryButton
            busy = true
            wrong = null
            doer.run(failed = { busy = false; wrong = "That didn't start. Look at ${c.name}, then try again." }) {
                val made = Api.start(doer.store, it, where, what, team, skip)
                busy = false
                if (made != null) onStarted(Screen.Terminal(it.id, made, name, what?.let { k -> if (k == "claude") "claude-code" else k }))
                else wrong = "It started, but its terminal isn't there yet. You'll find it in the list."
            }
        }
    }
}
