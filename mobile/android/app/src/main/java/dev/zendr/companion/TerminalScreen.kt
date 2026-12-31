package dev.zendr.companion

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.SmallFloatingActionButton
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.OffsetMapping
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.input.TransformedText
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch

/** The keys along the bottom, as on a keyboard: what each says and what it presses. */
private val KEYS = listOf(
    Triple("Esc", "esc", "Escape"), Triple("Tab", "tab", "Tab"),
    Triple("↑", "up", "Up"), Triple("↓", "down", "Down"), Triple("←", "left", "Left"), Triple("→", "right", "Right"),
    Triple("⏎", "enter", "Enter"), Triple("^C", "ctrl+c", "Control C"),
)

/** More of them, for when they're asked for. Shift+Tab is how Claude Code changes its mode. */
private val MORE = listOf(
    Triple("⇧Tab", "shift+tab", "Shift Tab"), Triple("^D", "ctrl+d", "Control D"), Triple("^L", "ctrl+l", "Control L"), Triple("^R", "ctrl+r", "Control R"),
    Triple("^Z", "ctrl+z", "Control Z"), Triple("PgUp", "pageup", "Page up"), Triple("PgDn", "pagedown", "Page down"), Triple("⌫", "backspace", "Backspace"),
)

private const val MIN_TEXT = 5f
private const val MAX_TEXT = 22f

/** One session on one computer: its screen, kept up to date, and ways to answer it. */
@Composable
fun TerminalScreen(store: Store, s: Screen.Terminal, onBack: () -> Unit, onPair: () -> Unit) {
    val scope = rememberCoroutineScope()
    val snack = remember { SnackbarHostState() }
    val clipboard = LocalClipboardManager.current
    var screen by remember { mutableStateOf<ScreenText?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var problem by remember { mutableStateOf<Problem?>(null) }
    // Failed reads in a row; the help pops up once per run of them.
    var misses by remember { mutableIntStateOf(0) }
    var help by remember { mutableStateOf(false) }
    var helped by remember { mutableStateOf(false) }
    var status by remember { mutableStateOf(s.status) }
    var input by remember { mutableStateOf(TextFieldValue("")) }
    var suggestions by remember { mutableStateOf<List<String>>(emptyList()) }
    var textSize by remember { mutableFloatStateOf(store.textSize) }
    // The size that fits the computer's terminal to this screen's width (set as it's measured).
    var fitSize by remember { mutableFloatStateOf(11f) }
    var wrap by remember { mutableStateOf(store.wrap) }
    var menu by remember { mutableStateOf(false) }
    var refreshNow by remember { mutableStateOf(0) }
    val list = rememberLazyListState()
    fun computer() = store.computers().firstOrNull { it.id == s.computer }
    val computerName = remember { computer()?.name.orEmpty() }
    var moreKeys by remember { mutableStateOf(false) }
    var queueing by remember { mutableStateOf<String?>(null) }
    // Its state comes with the computer's desk, the moment it changes there.
    val desk = Desks.of(s.computer).desk
    val session = desk?.session(s.terminal)
    LaunchedEffect(session?.status, session != null) { if (session != null) status = session.status }
    val app = session?.app ?: s.app
    val title = if (s.title == "Session" && session != null) session.title else s.title
    val doer = remember { Doer(scope, snack, store, computer()) }

    // The screen stays on while you watch an agent work.
    val view = LocalView.current
    DisposableEffect(Unit) {
        view.keepScreenOn = store.awake
        onDispose { view.keepScreenOn = false }
    }

    // Read the screen about once a second while the app is in front, and at once after you press
    // or send something.
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(s.terminal, refreshNow) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                val c = computer()
                if (c == null) {
                    problem = Problem.Missing
                    break
                }
                runCatching { Api.screen(store, c, s.terminal) }
                    .onSuccess { if (it != screen) screen = it; error = null; problem = null; misses = 0; helped = false }
                    .onFailure {
                        error = it.message
                        problem = it.problem()
                        misses++
                        if (problem == Problem.Offline && misses >= HELP_AFTER + 1 && !helped) { help = true; helped = true }
                    }
                delay(if (status == "working") 800 else 1200)
            }
        }
    }

    val palette = screen?.palette ?: Palette.Default
    val lines: List<AnnotatedString> = remember(screen) {
        val sc = screen ?: return@remember emptyList()
        val all = if (sc.styled) Ansi.lines(sc.text, palette) else sc.text.replace("\r\n", "\n").split('\n').map { AnnotatedString(it) }
        all.dropLastWhile { it.text.isBlank() }
    }
    val plain = remember(lines) { lines.joinToString("\n") { it.text } }
    val choices = remember(plain, status) { if (status == "blocked") Choices.find(plain) else emptyList() }

    // Reading back: while you're scrolled up the screen holds still (new output waits below), and
    // earlier lines load as you near the top. Back at the bottom, or after you send something, it's
    // live again.
    var held by remember { mutableStateOf<List<AnnotatedString>?>(null) }
    var heldAt by remember { mutableStateOf<ScreenText?>(null) }
    var loadingEarlier by remember { mutableStateOf(false) }
    var topNote by remember { mutableStateOf<String?>(null) }
    val liveLines by rememberUpdatedState(lines)
    val liveScreen by rememberUpdatedState(screen)
    val shown = held ?: lines
    val newOutput = held != null && screen != heldAt
    LaunchedEffect(list) {
        snapshotFlow { list.firstVisibleItemIndex == 0 && list.firstVisibleItemScrollOffset < 24 }
            .distinctUntilChanged()
            .collect { bottom ->
                if (bottom) {
                    held = null; heldAt = null; topNote = null
                } else if (held == null) {
                    held = liveLines; heldAt = liveScreen
                }
            }
    }
    LaunchedEffect(list) {
        snapshotFlow { (list.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0) to list.layoutInfo.totalItemsCount }
            .collect { (last, total) ->
                val h = held ?: return@collect
                if (topNote != null || total == 0 || last < total - 40) return@collect
                val c = computer() ?: return@collect
                loadingEarlier = true
                runCatching { Api.screen(store, c, s.terminal, History.MOST) }
                    .onSuccess { more ->
                        val fetched = if (more.styled) Ansi.lines(more.text, more.palette ?: Palette.Default)
                        else more.text.replace("\r\n", "\n").split('\n').map { AnnotatedString(it) }
                        val n = History.earlier(fetched.map { it.text }, h.map { it.text })
                        // Earlier lines go above (the list's far end), so what you're reading stays put.
                        if (n != null && n > 0 && held === h) held = fetched.take(n) + h
                        topNote = when {
                            n == null -> "Earlier lines changed on the computer. Jump to the newest to see them."
                            fetched.size >= History.MOST -> "That's the last ${"%,d".format(History.MOST)} lines."
                            else -> "The start of this terminal."
                        }
                    }
                    .onFailure { snack.showSnackbar(it.message ?: "Couldn't load earlier lines") }
                loadingEarlier = false
            }
    }

    // Shells get suggestions from the computer's command history, as on the computer.
    val shell = app == null
    LaunchedEffect(input.text) {
        val c = computer()
        if (!shell || c == null || input.text.isBlank()) {
            suggestions = emptyList()
            return@LaunchedEffect
        }
        delay(180)
        suggestions = Api.suggest(store, c, input.text)
    }
    val ghost = suggestions.firstOrNull()
        ?.takeIf { input.selection.collapsed && input.selection.end == input.text.length }
        ?.removePrefix(input.text).orEmpty()

    fun act(block: suspend (Computer) -> Unit) {
        val c = computer() ?: return
        // Pressing or sending something takes you back to the live screen.
        scope.launch { list.scrollToItem(0) }
        scope.launch {
            runCatching { block(c) }.onFailure { snack.showSnackbar(it.message ?: "That didn't work") }
            runCatching { Api.screen(store, c, s.terminal) }.onSuccess { screen = it }
        }
    }

    fun press(key: String) {
        view.tap(store)
        act { Api.keys(store, it, s.terminal, listOf(key)) }
    }

    fun sendInput() {
        val t = input.text.trim()
        input = TextFieldValue("")
        suggestions = emptyList()
        // Nothing typed: Enter on its own.
        if (t.isEmpty()) press("enter") else act { Api.send(store, it, s.terminal, t, force = true) }
    }

    fun acceptSuggestion() {
        val full = input.text + ghost
        input = TextFieldValue(full, TextRange(full.length))
    }

    Box(Modifier.fillMaxSize()) {
      Column(Modifier.fillMaxSize()) {
        Bar(
            title, onBack = onBack,
            sub = {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    StatusPill(status)
                    val on = listOfNotNull(session?.doing, computerName.takeIf { it.isNotEmpty() }).joinToString(" · ")
                    Text(on, fontSize = 12.5.sp, color = tones.muted, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 8.dp))
                }
            },
        ) {
            if (desk?.live == true && app != null) IconAction(Glyphs.Stack, "Queue something for ${title}") { queueing = "" }
            Box {
                IconButton(onClick = { menu = true }) { Icon(Icons.Default.MoreVert, "More", tint = tones.text) }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }, shape = RoundedCornerShape(16.dp), containerColor = tones.card) {
                    @Composable
                    fun item(text: String, icon: androidx.compose.ui.graphics.vector.ImageVector, on: Boolean = false, stay: Boolean = false, onClick: () -> Unit) = DropdownMenuItem(
                        text = { Text(text, fontSize = 15.sp, color = tones.text) }, leadingIcon = { Icon(icon, null, tint = tones.muted, modifier = Modifier.size(19.dp)) },
                        trailingIcon = if (on) ({ Icon(Glyphs.Tick, null, tint = tones.accent, modifier = Modifier.size(18.dp)) }) else null, onClick = { if (!stay) menu = false; onClick() },
                    )
                    item("Show on the computer", Glyphs.Laptop) { act { Api.focus(store, it, s.terminal); snack.showSnackbar("It's in front on ${it.name}") } }
                    item("Copy the screen", Glyphs.Licence) {
                        clipboard.setText(AnnotatedString(plain))
                        scope.launch { snack.showSnackbar("Copied") }
                    }
                    HorizontalDivider(color = tones.line)
                    item("Wrap long lines", Glyphs.Wrap, wrap) { wrap = !wrap; store.wrap = wrap }
                    item("Fit to the screen's width", Glyphs.Eye, textSize == 0f) { textSize = 0f; store.textSize = 0f }
                    item("Bigger text", Glyphs.Plus, stay = true) { textSize = ((if (textSize == 0f) fitSize else textSize) + 1f).coerceAtMost(MAX_TEXT); store.textSize = textSize }
                    item("Smaller text", Glyphs.Text, stay = true) { textSize = ((if (textSize == 0f) fitSize else textSize) - 1f).coerceAtLeast(MIN_TEXT); store.textSize = textSize }
                }
            }
        }
        // Nothing to show but the trouble: a screen for it. An offline blip keeps the screen, with a note.
        val shownProblem = problem?.takeIf { screen == null || it != Problem.Offline }
        if (shownProblem != null) ProblemView(
            shownProblem, computerName.ifEmpty { "the computer" }, error,
            onRetry = { refreshNow++ }, onHelp = { help = true }, onPair = onPair, onBack = onBack,
        ) else Column(Modifier.fillMaxSize().imePadding().navigationBarsPadding()) {
            // ------------------------------------------------ the screen
            BoxWithConstraints(
                Modifier.weight(1f).fillMaxWidth().padding(horizontal = 6.dp)
                    .clip(RoundedCornerShape(16.dp)).background(palette.bg)
                    .pinchToZoom { zoom ->
                        val from = if (textSize == 0f) fitSize else textSize
                        textSize = (from * zoom).coerceIn(MIN_TEXT, MAX_TEXT)
                        store.textSize = textSize
                    },
            ) {
                val density = LocalDensity.current
                val measurer = rememberTextMeasurer()
                // One monospace character's width in px at 10sp.
                val charAt10 = remember(measurer, density) {
                    measurer.measure("0000000000", TextStyle(fontFamily = Mono, fontSize = 10.sp)).size.width / 10f
                }
                val padPx = with(density) { 10.dp.toPx() }
                val room = (constraints.maxWidth - 2 * padPx).coerceAtLeast(1f)
                val cols = screen?.cols?.takeIf { it > 0 } ?: lines.maxOfOrNull { it.length }?.coerceIn(40, 400) ?: 80
                val fit = (10f * room / (cols * charAt10)).coerceIn(MIN_TEXT, 16f)
                SideEffect { fitSize = fit }
                val size = if (textSize == 0f) fit else textSize
                val lineWidthPx = maxOf(room, cols * charAt10 * size / 10f)
                val style = TextStyle(fontFamily = Mono, fontSize = size.sp, lineHeight = (size * 1.22f).sp, color = palette.fg)
                val atBottom by remember { derivedStateOf { list.firstVisibleItemIndex == 0 && list.firstVisibleItemScrollOffset < 24 } }
                val hScroll = rememberScrollState()

                when {
                    screen == null -> Column(Modifier.padding(16.dp).semantics { contentDescription = "Loading" }, verticalArrangement = Arrangement.spacedBy(11.dp)) {
                        listOf(0.5f, 0.82f, 0.64f, 0.3f, 0.74f, 0.58f).forEach { Bone(Modifier.fillMaxWidth(it).height(12.dp)) }
                    }
                    else -> SelectionContainer {
                        Box(if (wrap) Modifier.fillMaxSize() else Modifier.fillMaxSize().horizontalScroll(hScroll)) {
                            // Newest at the bottom, and kept there while you're there.
                            LazyColumn(
                                state = list,
                                reverseLayout = true,
                                contentPadding = PaddingValues(10.dp),
                                modifier = (if (wrap) Modifier.fillMaxWidth() else Modifier.width(with(density) { (lineWidthPx + 2 * padPx).toDp() })).fillMaxHeight(),
                            ) {
                                items(shown.asReversed()) { line ->
                                    Text(line.ifEmpty { AnnotatedString(" ") }, style = style, softWrap = wrap, maxLines = if (wrap) Int.MAX_VALUE else 1)
                                }
                                // At the top, while you read back.
                                if (held != null && (loadingEarlier || topNote != null)) {
                                    item {
                                        Text(
                                            if (loadingEarlier) "Loading earlier lines…" else topNote.orEmpty(),
                                            color = palette.fg.copy(alpha = 0.6f), fontSize = 12.sp,
                                            modifier = Modifier.padding(vertical = 8.dp),
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
                androidx.compose.animation.AnimatedVisibility(!atBottom && screen != null, modifier = Modifier.align(Alignment.BottomEnd).padding(12.dp)) {
                    // Straight to the live screen (an animation through 2,000 lines takes too long).
                    if (newOutput) {
                        ExtendedFloatingActionButton(
                            onClick = { scope.launch { list.scrollToItem(0) } },
                            icon = { Icon(Icons.Default.KeyboardArrowDown, null) },
                            text = { Text("New output") }, containerColor = tones.fill, contentColor = tones.onFill,
                        )
                    } else {
                        SmallFloatingActionButton(onClick = { scope.launch { list.scrollToItem(0) } }, containerColor = tones.raised, contentColor = tones.text) {
                            Icon(Icons.Default.KeyboardArrowDown, "Jump to the newest")
                        }
                    }
                }
                if (error != null && screen != null) {
                    Text(
                        "Reconnecting to ${computerName.ifEmpty { "the computer" }}… Tap for help", color = tones.canvas, fontSize = 12.5.sp, fontWeight = FontWeight.Medium, textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                        maxLines = 1, overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.align(Alignment.TopCenter).fillMaxWidth()
                            .background(tones.working)
                            .clickable { help = true }.padding(horizontal = 12.dp, vertical = 6.dp),
                    )
                }
            }

            // ------------------------------------------------ what the agent is asking
            AnimatedVisibility(choices.isNotEmpty()) {
                // The last ones, while they go.
                val shownChoices = remember { mutableStateOf(choices) }.also { if (choices.isNotEmpty()) it.value = choices }.value
                Column(Modifier.padding(start = 10.dp, end = 10.dp, top = 10.dp)) {
                    Text("Choose an answer", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = tones.blocked, modifier = Modifier.padding(start = 4.dp, bottom = 8.dp))
                    AnswerChips(shownChoices.map { Answer(it.key, it.label, it.label) }, full = true) { press(it.key) }
                }
            }

            // ------------------------------------------------ what waits for it
            desk?.queue?.get(s.terminal)?.takeIf { it.isNotEmpty() }?.let { waiting ->
                Column(Modifier.padding(horizontal = 10.dp).padding(top = 8.dp).fillMaxWidth().background(tones.card, RoundedCornerShape(14.dp)).padding(vertical = 2.dp)) {
                    for (q in waiting.take(3)) QueuedRow(q) { doer.run { Api.unqueue(store, it, s.terminal, q.id) } }
                    if (waiting.size > 3) Text("and ${waiting.size - 3} more", fontSize = 12.5.sp, color = tones.dim, modifier = Modifier.padding(start = 38.dp, bottom = 9.dp))
                }
            }

            // ------------------------------------------------ keys
            Column(Modifier.padding(horizontal = 8.dp, vertical = 8.dp)) {
                AnimatedVisibility(moreKeys) { KeyRow(MORE, Modifier.padding(bottom = 5.dp)) { press(it) } }
                Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                    KeyRow(KEYS, Modifier.weight(1f)) { press(it) }
                    KeyCap("•••", "More keys", Modifier.width(38.dp), moreKeys) { view.tap(store); moreKeys = !moreKeys }
                }
            }

            // ------------------------------------------------ suggestions and the reply box
            if (suggestions.isNotEmpty()) {
                LazyRow(contentPadding = PaddingValues(horizontal = 8.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(suggestions) { cmd ->
                        Surface(
                            onClick = { input = TextFieldValue(cmd, TextRange(cmd.length)) },
                            shape = RoundedCornerShape(50),
                            color = tones.fill.copy(alpha = 0.2f),
                        ) {
                            Text(cmd, fontFamily = Mono, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
                                color = tones.accent, modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp))
                        }
                    }
                }
            }
            Row(Modifier.fillMaxWidth().padding(start = 8.dp, end = 8.dp, top = 6.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                val ghostColor = tones.dim
                TextField(
                    value = input,
                    onValueChange = { input = it },
                    modifier = Modifier.weight(1f).onPreviewKeyEvent { e ->
                        // A keyboard's Tab or → takes the suggestion, as on the computer.
                        if (e.type == KeyEventType.KeyDown && ghost.isNotEmpty() && (e.key == Key.Tab || e.key == Key.DirectionRight)) {
                            acceptSuggestion(); true
                        } else false
                    },
                    placeholder = { Text(if (shell) "Type a command…" else "Message $title…", color = tones.dim, fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    maxLines = 5,
                    shape = RoundedCornerShape(18.dp),
                    colors = TextFieldDefaults.colors(
                        focusedContainerColor = tones.card, unfocusedContainerColor = tones.card, cursorColor = tones.accent,
                        focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent, disabledIndicatorColor = Color.Transparent,
                    ),
                    textStyle = TextStyle(fontFamily = if (shell) Mono else Sans, fontSize = 15.sp),
                    visualTransformation = GhostText(ghost, ghostColor),
                    keyboardOptions = KeyboardOptions(
                        imeAction = ImeAction.Send,
                        autoCorrectEnabled = !shell,
                        capitalization = if (shell) KeyboardCapitalization.None else KeyboardCapitalization.Sentences,
                    ),
                    keyboardActions = KeyboardActions(onSend = { sendInput() }),
                    trailingIcon = if (ghost.isNotEmpty()) {
                        { IconButton(onClick = { acceptSuggestion() }) { Text("⇥", fontSize = 18.sp, color = tones.accent) } }
                    } else null,
                )
                Spacer(Modifier.width(6.dp))
                // While an agent works, what you write can also wait until it's free.
                AnimatedVisibility(!shell && desk?.live == true && desk.queue != null && status == "working" && input.text.isNotBlank()) {
                    SendKey(Glyphs.Stack, "Queue it for later", tones.raised, tones.text) { queueing = input.text; input = TextFieldValue("") }
                }
                SendKey(if (input.text.isBlank()) Glyphs.Enter else Glyphs.Up, if (input.text.isBlank()) "Press Enter" else "Send", tones.fill, tones.onFill) { view.tap(store); sendInput() }
            }
        }
      }
      SnackbarHost(snack, Modifier.align(Alignment.BottomCenter).imePadding().padding(bottom = 130.dp))
    }

    queueing?.let { first -> QueueDialog(doer, session ?: Session(s.terminal, title, app, status, ""), first) { queueing = null } }
    if (help) ConnectionHelp(computerName.ifEmpty { "the computer" }, computer()?.node != null, onRetry = { help = false; refreshNow++ }, onClose = { help = false })
}

@Composable
private fun SendKey(icon: androidx.compose.ui.graphics.vector.ImageVector, label: String, back: Color, ink: Color, onClick: () -> Unit) {
    Box(Modifier.padding(start = 6.dp).size(50.dp).press(RoundedCornerShape(17.dp), label = label, onClick = onClick).background(back).semantics { contentDescription = label }, contentAlignment = Alignment.Center) {
        Icon(icon, null, tint = ink, modifier = Modifier.size(21.dp))
    }
}

@Composable
private fun KeyRow(keys: List<Triple<String, String, String>>, modifier: Modifier = Modifier, onPress: (String) -> Unit) {
    Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        for ((label, key, name) in keys) KeyCap(label, name, Modifier.weight(1f)) { onPress(key) }
    }
}

@Composable
private fun KeyCap(label: String, name: String, modifier: Modifier, on: Boolean = false, onClick: () -> Unit) {
    val t = tones
    Box(
        modifier.height(44.dp).press(RoundedCornerShape(11.dp), label = name, onClick = onClick).background(if (on) t.fill.copy(alpha = 0.25f) else t.card).semantics { contentDescription = name },
        contentAlignment = Alignment.Center,
    ) { if (label == "⏎") Icon(Glyphs.Enter, null, tint = t.text, modifier = Modifier.size(19.dp)) else Text(label, fontSize = if (label.length > 2) 12.sp else 16.sp, fontWeight = FontWeight.Medium, color = if (on) t.accent else t.text, maxLines = 1, softWrap = false) }
}

/** The rest of a suggested command after what's typed, in grey (Warp's ghost text). */
private class GhostText(private val ghost: String, private val color: Color) : VisualTransformation {
    override fun filter(text: AnnotatedString): TransformedText {
        if (ghost.isEmpty()) return TransformedText(text, OffsetMapping.Identity)
        val out = buildAnnotatedString {
            append(text)
            withStyle(SpanStyle(color = color)) { append(ghost) }
        }
        val mapping = object : OffsetMapping {
            override fun originalToTransformed(offset: Int) = offset
            override fun transformedToOriginal(offset: Int) = offset.coerceAtMost(text.length)
        }
        return TransformedText(out, mapping)
    }

    override fun equals(other: Any?) = other is GhostText && other.ghost == ghost && other.color == color
    override fun hashCode() = ghost.hashCode() * 31 + color.hashCode()
}

/** Two fingers change the text size; one finger still scrolls. */
private fun Modifier.pinchToZoom(onZoom: (Float) -> Unit): Modifier = pointerInput(Unit) {
    awaitEachGesture {
        awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
        do {
            val event = awaitPointerEvent(PointerEventPass.Initial)
            if (event.changes.count { it.pressed } >= 2) {
                val zoom = event.calculateZoom()
                if (zoom != 1f) onZoom(zoom)
                event.changes.forEach { it.consume() }
            }
        } while (event.changes.any { it.pressed })
    }
}
