package dev.zendr.companion

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.systemGestureExclusion
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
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
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlin.math.ceil

/** A key along the bottom, as on a keyboard: what's on it, and what it presses. */
private class Cap(val key: String, val name: String, val text: String? = null, val icon: ImageVector? = null)

private val KEYS = listOf(
    Cap("esc", "Escape", "Esc"), Cap("tab", "Tab", "Tab"),
    Cap("up", "Up", icon = Glyphs.KeyUp), Cap("down", "Down", icon = Glyphs.KeyDown), Cap("left", "Left", icon = Glyphs.KeyLeft), Cap("right", "Right", icon = Glyphs.KeyRight),
    Cap("enter", "Enter", icon = Glyphs.Enter), Cap("ctrl+c", "Control C", "^C"),
)

/** More of them, for when they're asked for. Shift+Tab is how Claude Code changes its mode. */
private val MORE = listOf(
    Cap("shift+tab", "Shift Tab", "Tab", Glyphs.Shift), Cap("ctrl+d", "Control D", "^D"), Cap("ctrl+l", "Control L", "^L"), Cap("ctrl+r", "Control R", "^R"),
    Cap("ctrl+z", "Control Z", "^Z"), Cap("pageup", "Page up", "PgUp"), Cap("pagedown", "Page down", "PgDn"), Cap("backspace", "Backspace", icon = Glyphs.Backspace),
)

private const val MIN_TEXT = 5f
private const val MAX_TEXT = 22f
/** The usual text size, when the terminal is laid out for the phone. */
private const val USUAL_TEXT = 12f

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
    // The size the text has when none is set: the usual one, or what fits the computer's width.
    var autoSize by remember { mutableFloatStateOf(USUAL_TEXT) }
    // Laid out for this phone: as many columns and rows as it has room for (measured below).
    var own by remember { mutableStateOf(store.ownWidth) }
    var want by remember { mutableStateOf<Fit?>(null) }
    // Takes it back from the computer, with the next read.
    var claim by remember { mutableStateOf(false) }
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
    var reader by remember { mutableStateOf<Reader?>(null) }
    // On its way back down from where you read.
    var returning by remember { mutableStateOf(false) }
    suspend fun read(c: Computer) {
        val take = claim
        claim = false
        val now = Api.screen(store, c, s.terminal, fit = if (own) want else null, claim = take)
        // While you read back in a program that scrolls itself, its screen is what you read.
        if ((reader == null && !returning || !now.full) && now != screen) screen = now
    }
    LaunchedEffect(s.terminal, refreshNow, own, want) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            // Its room is measured in a moment.
            while (own && want == null) delay(16)
            while (true) {
                val c = computer()
                if (c == null) {
                    problem = Problem.Missing
                    break
                }
                runCatching { read(c) }
                    .onSuccess { error = null; problem = null; misses = 0; helped = false }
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

    // Closed here: the computer lays it out for its own window again.
    val tellsFit by rememberUpdatedState(screen?.fit != null || screen?.full == true)
    DisposableEffect(s.terminal) {
        onDispose { if (tellsFit) computer()?.let { c -> Desks.later { Api.left(store, c, s.terminal) } } }
    }

    val palette = screen?.palette ?: Palette.Default
    val lines: List<AnnotatedString> = remember(screen) {
        val sc = screen ?: return@remember emptyList()
        val all = if (sc.styled) Ansi.lines(sc.text, palette) else sc.text.replace("\r\n", "\n").split('\n').map { AnnotatedString(it) }
        all.dropLastWhile { it.text.isBlank() }
    }
    val plain = remember(lines) { lines.joinToString("\n") { it.text } }
    // What it asks, as the computer knows it (also when it has no numbers); else as it's read here.
    val choices = remember(plain, status, desk?.asks) {
        session?.let { desk.answers(it) }?.takeIf { it.isNotEmpty() }
            ?: if (status == "blocked") Choices.find(plain).map { Answer(it.key, it.label, it.label) } else emptyList()
    }

    // Reading back: while you're scrolled up the screen holds still (new output waits below), and
    // earlier lines load as you near the top, all the way to the start. Back at the bottom, or after
    // you send something, it's live again.
    var held by remember { mutableStateOf<List<AnnotatedString>?>(null) }
    var heldAt by remember { mutableStateOf<ScreenText?>(null) }
    var loadingEarlier by remember { mutableStateOf(false) }
    var topNote by remember { mutableStateOf<String?>(null) }
    // All the way up, in one go.
    var jump by remember { mutableStateOf<Job?>(null) }
    // How far a finger went on past the top of what was there.
    var owed by remember { mutableFloatStateOf(0f) }
    val reading = remember { Mutex() }
    val wheel = remember { Mutex() }
    val liveLines by rememberUpdatedState(lines)
    val liveScreen by rememberUpdatedState(screen)
    val shown = held ?: lines
    val newOutput = held != null && reader == null && screen != heldAt
    val atBottom by remember { derivedStateOf { list.firstVisibleItemIndex == 0 && list.firstVisibleItemScrollOffset < 24 } }

    fun hold() {
        if (held != null) return
        val sc = liveScreen ?: return
        held = liveLines
        heldAt = sc
        if (sc.full) reader = Reader(liveLines, sc.rows.takeIf { it > 0 } ?: liveLines.size) { steps, times ->
            val c = computer() ?: return@Reader emptyList()
            wheel.withLock { Api.scroll(store, c, s.terminal, steps, times) }.map { Ansi.lines(it, sc.palette ?: Palette.Default) }
        }
    }

    fun release() {
        val was = reader
        jump?.cancel()
        jump = null
        held = null; heldAt = null; topNote = null; reader = null; owed = 0f
        val c = computer() ?: return
        if (was != null) {
            returning = true
            scope.launch {
                runCatching { wheel.withLock { Api.newest(store, c, s.terminal) } }
                returning = false
                runCatching { read(c) }
            }
        }
    }

    /** Puts more above what's held: [all] of it, or some. In the main thread: it moves the list as answers come. */
    suspend fun earlier(all: Boolean) = withContext(Dispatchers.Main.immediate) { reading.withLock {
        val h = held ?: return@withLock
        if (topNote != null) return@withLock
        val c = computer() ?: return@withLock
        loadingEarlier = true
        try {
            val back = reader
            if (back != null) {
                back.more(if (all) Int.MAX_VALUE / 2 else 2 * (heldAt?.rows ?: 40)) { more ->
                    if (reader === back) {
                        held = more
                        // The list goes on under a finger that was waiting for it.
                        if (owed > 0f) { list.dispatchRawDelta(owed); owed = 0f }
                    }
                }
                if (back.start && reader === back) topNote = "The start of this session."
            } else {
                val ask = if (all) History.MOST else History.next(h.size)
                val more = Api.screen(store, c, s.terminal, ask, fit = if (own) want else null)
                val fetched = if (more.styled) Ansi.lines(more.text, more.palette ?: Palette.Default)
                else more.text.replace("\r\n", "\n").split('\n').map { AnnotatedString(it) }
                val n = History.earlier(fetched.map { it.text }, h.map { it.text })
                // Earlier lines go above (the list's far end), so what you're reading stays put.
                if (n != null && n > 0 && held === h) held = fetched.take(n) + h
                val older = more.fit == null && fetched.size >= History.OLDER - 200 && fetched.size <= History.OLDER
                topNote = when {
                    n == null -> "Earlier lines changed on the computer. Jump to the newest to see them."
                    older -> "That's the last ${"%,d".format(History.OLDER)} lines."
                    // Empty rows at its end aren't sent, so a full answer can be a screen short.
                    fetched.size < ask - 200 -> "The start of this terminal."
                    ask >= History.MOST -> "That's the last ${"%,d".format(History.MOST)} lines."
                    else -> null
                }
            }
        } finally {
            loadingEarlier = false
        }
    } }

    LaunchedEffect(list) {
        snapshotFlow { atBottom }.distinctUntilChanged().collect { bottom -> if (bottom) { if (held != null) release() } else hold() }
    }
    LaunchedEffect(list) {
        snapshotFlow { Triple(list.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0, list.layoutInfo.totalItemsCount, held != null && topNote == null) }
            .collect { (last, total, more) ->
                val ahead = maxOf(40, 2 * (heldAt?.rows ?: 0))
                if (more && total > 0 && last >= total - ahead) {
                    try { earlier(all = false) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { snack.showSnackbar(e.message ?: "Couldn't load earlier lines") }
                }
            }
    }
    // Asked for more and then left at the newest: it's live again.
    LaunchedEffect(held != null, atBottom, loadingEarlier, list.isScrollInProgress, jump) {
        if (held != null && atBottom && !loadingEarlier && !list.isScrollInProgress && jump == null) { delay(900); release() }
    }
    // A screen with nothing above it can't scroll: pulling it down asks for what came before.
    val pull = remember(list) {
        object : NestedScrollConnection {
            override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
                if (available.y > 0f && source == NestedScrollSource.UserInput && topNote == null && liveScreen?.full == true) {
                    hold()
                    owed += available.y
                }
                return Offset.Zero
            }

            override suspend fun onPostFling(consumed: androidx.compose.ui.unit.Velocity, available: androidx.compose.ui.unit.Velocity): androidx.compose.ui.unit.Velocity {
                if (owed > 0f) owed += (available.y * 0.12f).coerceIn(0f, 1600f)
                return androidx.compose.ui.unit.Velocity.Zero
            }
        }
    }

    fun toStart() {
        if (jump != null) { jump?.cancel(); jump = null; return }
        hold()
        jump = scope.launch {
            try {
                while (topNote == null && held != null) {
                    val had = held?.size
                    earlier(all = true)
                    // Nothing came, and no reason why: not asked again and again.
                    if (topNote == null && held?.size == had) break
                }
                if (held != null) list.scrollToItem((list.layoutInfo.totalItemsCount - 1).coerceAtLeast(0), 0)
                // The newest lines come in just before it knows where the start is.
                delay(60)
                if (held != null) list.scrollToItem((list.layoutInfo.totalItemsCount - 1).coerceAtLeast(0), 0)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                snack.showSnackbar(e.message ?: "Couldn't load earlier lines")
            } finally {
                jump = null
            }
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
        if (held != null) release()
        scope.launch { list.scrollToItem(0) }
        scope.launch {
            // Not before the program is back down from where you read.
            wheel.withLock { }
            runCatching { block(c) }.onFailure { snack.showSnackbar(it.message ?: "That didn't work") }
            claim = own
            runCatching { read(c) }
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
                IconButton(onClick = { menu = true }) { Icon(Glyphs.Menu, "More", tint = tones.text) }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }, shape = RoundedCornerShape(16.dp), containerColor = tones.card) {
                    @Composable
                    fun item(text: String, icon: androidx.compose.ui.graphics.vector.ImageVector, on: Boolean = false, stay: Boolean = false, onClick: () -> Unit) = DropdownMenuItem(
                        text = { Text(text, fontSize = 15.sp, color = tones.text) }, leadingIcon = { Icon(icon, null, tint = tones.muted, modifier = Modifier.size(19.dp)) },
                        trailingIcon = if (on) ({ Icon(Glyphs.Tick, null, tint = tones.accent, modifier = Modifier.size(18.dp)) }) else null, onClick = { if (!stay) menu = false; onClick() },
                    )
                    item("Show on the computer", Glyphs.Laptop) { act { Api.focus(store, it, s.terminal); snack.showSnackbar("It's in front on ${it.name}") } }
                    item("Copy the screen", Glyphs.Copy) {
                        clipboard.setText(AnnotatedString(plain))
                        scope.launch { snack.showSnackbar("Copied") }
                    }
                    HorizontalDivider(color = tones.line)
                    item("Go to the start", Glyphs.Start) { toStart() }
                    HorizontalDivider(color = tones.line)
                    item("This phone's width", Glyphs.Phone, own) { own = true; store.ownWidth = true; claim = true; refreshNow++ }
                    item("The computer's width", Glyphs.Laptop, !own) {
                        own = false; store.ownWidth = false
                        if (tellsFit) computer()?.let { c -> scope.launch { runCatching { Api.left(store, c, s.terminal) }; refreshNow++ } }
                    }
                    HorizontalDivider(color = tones.line)
                    item("Bigger text", Glyphs.Bigger, stay = true) { textSize = ((if (textSize == 0f) autoSize else textSize) + 1f).coerceAtMost(MAX_TEXT); store.textSize = textSize }
                    item("Smaller text", Glyphs.Smaller, stay = true) { textSize = ((if (textSize == 0f) autoSize else textSize) - 1f).coerceAtLeast(MIN_TEXT); store.textSize = textSize }
                    item("Usual text size", Glyphs.Text, textSize == 0f) { textSize = 0f; store.textSize = 0f }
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
                        val from = if (textSize == 0f) autoSize else textSize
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
                val pad = 8.dp
                val padPx = with(density) { pad.toPx() }
                val room = (constraints.maxWidth - 2 * padPx).coerceAtLeast(1f)
                val cols = screen?.cols?.takeIf { it > 0 } ?: lines.maxOfOrNull { it.length }?.coerceIn(40, 400) ?: 80
                val auto = if (own) USUAL_TEXT else (10f * room / (cols * charAt10)).coerceIn(MIN_TEXT, 16f)
                SideEffect { autoSize = auto }
                val size = if (textSize == 0f) auto else textSize
                val style = TextStyle(fontFamily = Mono, fontSize = size.sp, lineHeight = (size * 1.22f).sp, color = palette.fg)
                // Its room without the keyboard: the terminal isn't laid out again each time that opens.
                var tall by remember(constraints.maxWidth) { mutableIntStateOf(0) }
                SideEffect { if (constraints.maxHeight > tall) tall = constraints.maxHeight }
                val rowPx = with(density) { ceil((size * 1.22f).sp.toPx()) }
                val fits = Fit((room / (charAt10 * size / 10f)).toInt().coerceAtLeast(20), ((maxOf(tall, constraints.maxHeight) - 2 * padPx) / rowPx).toInt().coerceAtLeast(8))
                // After a pinch or a turn of the phone, once it rests.
                LaunchedEffect(fits) { if (want != null) delay(300); want = fits }
                // Nothing goes past the edge: it has this phone's width, or its lines wrap (when it's
                // used on the computer, or that has an older Zendr).
                val laid = own && screen?.fit == true && (screen?.cols ?: 0) <= fits.cols
                val wrap = own && !laid
                val lineWidthPx = if (own) room else maxOf(room, cols * charAt10 * size / 10f)
                val hScroll = rememberScrollState()

                when {
                    screen == null -> Column(Modifier.padding(16.dp).semantics { contentDescription = "Loading" }, verticalArrangement = Arrangement.spacedBy(11.dp)) {
                        listOf(0.5f, 0.82f, 0.64f, 0.3f, 0.74f, 0.58f).forEach { Bone(Modifier.fillMaxWidth(it).height(12.dp)) }
                    }
                    else -> SelectionContainer {
                        Box((if (own) Modifier.fillMaxSize() else Modifier.fillMaxSize().horizontalScroll(hScroll)).nestedScroll(pull)) {
                            // Newest at the bottom, and kept there while you're there.
                            LazyColumn(
                                state = list,
                                reverseLayout = true,
                                contentPadding = PaddingValues(pad),
                                modifier = (if (own) Modifier.fillMaxWidth() else Modifier.width(with(density) { (lineWidthPx + 2 * padPx).toDp() })).fillMaxHeight(),
                            ) {
                                items(shown.asReversed()) { line ->
                                    Text(line.ifEmpty { AnnotatedString(" ") }, style = style, softWrap = wrap, maxLines = if (wrap) Int.MAX_VALUE else 1)
                                }
                                // At the top, while you read back.
                                if (held != null && (loadingEarlier || topNote != null)) item {
                                    Row(Modifier.padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                                        if (topNote == null) Turner(palette.fg.copy(alpha = 0.6f), 13.dp)
                                        Text(topNote ?: "Loading earlier lines", color = palette.fg.copy(alpha = 0.6f), fontSize = 12.sp, modifier = Modifier.padding(start = if (topNote == null) 8.dp else 0.dp))
                                    }
                                }
                            }
                        }
                    }
                }
                // Pulled past the top of a full screen: what came before is on its way.
                androidx.compose.animation.AnimatedVisibility(held != null && atBottom && loadingEarlier && jump == null, Modifier.align(Alignment.TopCenter).padding(top = 10.dp)) {
                    Row(Modifier.background(tones.raised, RoundedCornerShape(50)).padding(horizontal = 13.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Turner(tones.accent, 14.dp)
                        Text("Earlier lines", fontSize = 12.5.sp, color = tones.text, modifier = Modifier.padding(start = 8.dp))
                    }
                }
                if (screen != null) ScrollHandle(list, shown.size, Modifier.align(Alignment.CenterEnd)) { to -> scope.launch { list.scrollToItem(to) } }
                // Straight to the start, or to the live screen.
                androidx.compose.animation.AnimatedVisibility((!atBottom || jump != null) && screen != null, modifier = Modifier.align(Alignment.BottomEnd).padding(end = 22.dp, bottom = 12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (jump != null) {
                            ExtendedFloatingActionButton(
                                onClick = { toStart() }, icon = { Turner(tones.accent, 18.dp) },
                                text = { Text("${"%,d".format(shown.size)} lines. Stop") }, containerColor = tones.raised, contentColor = tones.text,
                            )
                            Spacer(Modifier.width(8.dp))
                        } else if (topNote == null || list.canScrollForward) {
                            SmallFloatingActionButton(onClick = { toStart() }, containerColor = tones.raised, contentColor = tones.text) { Icon(Glyphs.Start, "Go to the start", modifier = Modifier.size(20.dp)) }
                            Spacer(Modifier.width(6.dp))
                        }
                        if (newOutput) ExtendedFloatingActionButton(
                            onClick = { scope.launch { list.scrollToItem(0) } }, icon = { Icon(Glyphs.End, null, modifier = Modifier.size(20.dp)) },
                            text = { Text("New output") }, containerColor = tones.fill, contentColor = tones.onFill,
                        ) else SmallFloatingActionButton(onClick = { scope.launch { list.scrollToItem(0) } }, containerColor = tones.raised, contentColor = tones.text) {
                            Icon(Glyphs.End, "Jump to the newest", modifier = Modifier.size(20.dp))
                        }
                    }
                }
                if (own && screen?.fit == false && error == null) Row(
                    Modifier.align(Alignment.TopCenter).padding(8.dp).fillMaxWidth().press(RoundedCornerShape(12.dp), label = "Fit it to this phone") { claim = true; refreshNow++ }
                        .background(tones.raised).padding(horizontal = 12.dp, vertical = 9.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Glyphs.Laptop, null, tint = tones.muted, modifier = Modifier.size(16.dp))
                    Text("In use on the computer", fontSize = 13.sp, color = tones.muted, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(horizontal = 9.dp))
                    Text("Fit it to this phone", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = tones.accent)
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
                    AnswerChips(shownChoices, full = true) { a -> view.tap(store); act { Api.answer(store, it, s.terminal, a) } }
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
                    KeyCap(Cap("", "More keys", icon = Glyphs.More), Modifier.width(38.dp), moreKeys) { view.tap(store); moreKeys = !moreKeys }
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
                        // A keyboard's Tab or Right takes the suggestion, as on the computer.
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
                        { IconButton(onClick = { acceptSuggestion() }) { Icon(Glyphs.Tab, "Take the suggestion", tint = tones.accent, modifier = Modifier.size(20.dp)) } }
                    } else null,
                )
                Spacer(Modifier.width(6.dp))
                // While an agent works, what you write can also wait until it's free.
                AnimatedVisibility(!shell && desk?.live == true && desk.queue != null && status == "working" && input.text.isNotBlank()) {
                    SendKey(Glyphs.Stack, "Queue it for later", tones.raised, tones.text) { queueing = input.text; input = TextFieldValue("") }
                }
                SendKey(if (input.text.isBlank()) Glyphs.Enter else Glyphs.Send, if (input.text.isBlank()) "Press Enter" else "Send", tones.fill, tones.onFill) { view.tap(store); sendInput() }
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
private fun KeyRow(keys: List<Cap>, modifier: Modifier = Modifier, onPress: (String) -> Unit) {
    Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        for (k in keys) KeyCap(k, Modifier.weight(1f)) { onPress(k.key) }
    }
}

@Composable
private fun KeyCap(cap: Cap, modifier: Modifier, on: Boolean = false, onClick: () -> Unit) {
    val t = tones
    val ink = if (on) t.accent else t.text
    Row(
        modifier.height(44.dp).press(RoundedCornerShape(11.dp), label = cap.name, onClick = onClick).background(if (on) t.fill.copy(alpha = 0.25f) else t.card).semantics { contentDescription = cap.name },
        horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically,
    ) {
        if (cap.icon != null) Icon(cap.icon, null, tint = ink, modifier = Modifier.size(if (cap.text != null) 13.dp else 18.dp))
        if (cap.text != null) Text(cap.text, fontSize = if (cap.text.length > 2) 12.sp else 15.sp, fontWeight = FontWeight.Medium, color = ink, maxLines = 1, softWrap = false)
    }
}

/**
 * Where you are in what was read, along the edge: drag it to go anywhere from the start to the
 * newest. There while there's more than fits, and clear of the system's own edge swipe.
 */
@Composable
private fun ScrollHandle(list: LazyListState, total: Int, modifier: Modifier, onGo: (Int) -> Unit) {
    val fits by remember { derivedStateOf { list.layoutInfo.visibleItemsInfo.size.coerceAtLeast(1) } }
    val at by remember { derivedStateOf { list.firstVisibleItemIndex } }
    if (total <= fits + 2) return
    val most = (total - fits).coerceAtLeast(1)
    var held by remember { mutableStateOf(false) }
    val height = with(LocalDensity.current) { list.layoutInfo.viewportSize.height.toDp() }
    // Not laid out yet, or no room for one (a split screen with the keyboard open).
    if (height < 66.dp) return
    val thumb = (height * (fits / total.toFloat())).coerceIn(44.dp, height)
    val travel = height - thumb
    // The list begins at the bottom: 0 is the newest.
    var far by remember { mutableFloatStateOf(0f) }
    val share = if (held) far else 1f - (at / most.toFloat()).coerceIn(0f, 1f)
    val now by rememberUpdatedState(share)
    val end by rememberUpdatedState(most)
    val run by rememberUpdatedState(travel)
    Box(modifier.width(22.dp).fillMaxHeight()) {
        Box(
            Modifier.align(Alignment.TopEnd).offset(y = travel * share).width(22.dp).height(thumb).systemGestureExclusion()
                .pointerInput(list) {
                    detectVerticalDragGestures(
                        onDragStart = { far = now; held = true }, onDragEnd = { held = false }, onDragCancel = { held = false },
                    ) { change, by ->
                        change.consume()
                        far = (far + by / run.toPx().coerceAtLeast(1f)).coerceIn(0f, 1f)
                        onGo(((1f - far) * end).toInt())
                    }
                }.semantics { contentDescription = "Scroll" },
            contentAlignment = Alignment.CenterEnd,
        ) {
            Box(Modifier.padding(end = 4.dp, top = 3.dp, bottom = 3.dp).width(if (held) 7.dp else 4.dp).fillMaxHeight().background((if (held) tones.accent else tones.muted).copy(alpha = if (held) 1f else 0.55f), RoundedCornerShape(50)))
        }
    }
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
