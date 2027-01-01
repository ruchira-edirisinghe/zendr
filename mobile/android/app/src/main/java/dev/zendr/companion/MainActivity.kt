package dev.zendr.companion

import android.app.KeyguardManager
import android.content.Intent
import android.os.Bundle
import android.os.SystemClock
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay

/** The places in the bar at the bottom. */
enum class Place(val label: String) { Sessions("Sessions"), Hub("Hub"), Alerts("Alerts"), Settings("Settings") }

sealed class Screen {
    data object Main : Screen()
    data object Pair : Screen()
    data object About : Screen()
    data class Chat(val computer: String) : Screen()
    data class Terminal(
        val computer: String,
        val terminal: String,
        val title: String,
        val app: String? = null,
        val status: String? = null,
    ) : Screen()
}

class MainActivity : ComponentActivity() {
    // What's open, one on top of the other; the last is what you see.
    private val stack = mutableStateListOf<Screen>(Screen.Main)
    private var place by mutableStateOf(Place.Sessions)
    private var pendingLink by mutableStateOf<String?>(null)
    // Said once the sessions are there: a computer was just added.
    private var added by mutableStateOf<String?>(null)
    private var pendingUpdate by mutableStateOf(false)
    private var starting by mutableStateOf(true)
    private var locked by mutableStateOf(false)
    private var leftAt = 0L
    private val store by lazy { Store(this) }

    private val unlock = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        if (r.resultCode == RESULT_OK) locked = false
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        locked = store.lock
        starting = savedInstanceState == null
        handle(intent)
        Anywhere.prepare(this)
        Appearance.load(store)
        if (store.alerts) runCatching { WatchService.start(this) }
        setContent {
            // The status and navigation bars' icons follow light or dark, as the app does.
            val dark = tonesFor().dark
            LaunchedEffect(dark) {
                enableEdgeToEdge(
                    statusBarStyle = SystemBarStyle.auto(android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT) { dark },
                    navigationBarStyle = SystemBarStyle.auto(android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT) { dark },
                )
            }
            ZendrTheme { App() }
        }
    }

    override fun onStart() {
        super.onStart()
        // Back after a while: the phone's lock again, when that's on.
        if (store.lock && leftAt > 0 && SystemClock.elapsedRealtime() - leftAt > LOCK_AFTER) locked = true
        shield()
        Desks.hold(store, "app")
    }

    override fun onStop() {
        super.onStop()
        leftAt = SystemClock.elapsedRealtime()
        Desks.release("app")
    }

    /** With the lock on, the app's picture isn't kept among the recent ones. */
    private fun shield() {
        if (store.lock) window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
    }

    @Suppress("DEPRECATION") // One call that asks for a finger, a face or the PIN on every Android this runs on.
    private fun askForLock() {
        val ask = getSystemService(KeyguardManager::class.java)?.createConfirmDeviceCredentialIntent("Open Zendr", null)
        // The phone's own lock was taken off since: there's nothing to ask for.
        if (ask == null) { store.lock = false; locked = false } else unlock.launch(ask)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handle(intent)
    }

    // A pairing link (zendr://pair?...) or a tapped alert (which terminal on which computer).
    private fun handle(intent: Intent?) {
        intent ?: return
        intent.data?.toString()?.takeIf { it.startsWith("zendr://") }?.let { pendingLink = it; starting = false; only(Screen.Pair) }
        if (intent.getBooleanExtra(EXTRA_UPDATE, false)) pendingUpdate = true
        val c = intent.getStringExtra(EXTRA_COMPUTER)
        val t = intent.getStringExtra(EXTRA_TERMINAL)
        if (c != null && t != null) {
            starting = false
            store.current = c
            only(Screen.Terminal(c, t, intent.getStringExtra(EXTRA_TITLE) ?: "Session", intent.getStringExtra(EXTRA_APP), intent.getStringExtra(EXTRA_STATUS)))
        }
    }

    private fun open(s: Screen) { if (stack.last() != s) stack += s }
    private fun back() { if (stack.size > 1) stack.removeAt(stack.lastIndex) }
    private fun only(s: Screen) { stack.clear(); stack += Screen.Main; stack += s }

    @Composable
    private fun App() {
        if (locked) {
            LockScreen(::askForLock)
            return
        }
        Box(Modifier.fillMaxSize()) {
            BackHandler(stack.size == 1 && place != Place.Sessions) { place = Place.Sessions }
            BackHandler(stack.size > 1) { back() }
            var depth by remember { mutableStateOf(stack.size) }
            val deeper = stack.size >= depth
            LaunchedEffect(stack.size) { depth = stack.size }
            // One slides in over the other, and back out the way it came.
            AnimatedContent(
                stack.last(), label = "screen",
                transitionSpec = {
                    val ease = tween<androidx.compose.ui.unit.IntOffset>(300, easing = FastOutSlowInEasing)
                    val way = if (deeper) 1 else -1
                    (slideInHorizontally(ease) { way * it / 5 } + fadeIn(tween(220))) togetherWith (slideOutHorizontally(ease) { -way * it / 7 } + fadeOut(tween(150)))
                },
            ) { s ->
                when (s) {
                    Screen.Main -> Shell(
                        store, place, onPlace = { place = it }, onOpen = ::open, onPair = { open(Screen.Pair) },
                        onUpdate = { Updates.latest?.let { r -> Updates.offer = r } ?: run { pendingUpdate = true } }, onLock = ::shield,
                        said = added, onSaid = { added = null },
                    )
                    Screen.Pair -> PairScreen(store, pendingLink) { c ->
                        pendingLink = null
                        if (c != null) { added = "${c.name} is added. Its code is ${c.code}, as on its own screen."; store.current = c.id; place = Place.Sessions; Desks.refresh(store) }
                        while (stack.size > 1) back()
                    }
                    Screen.About -> AboutScreen(store, onBack = ::back)
                    is Screen.Chat -> ChatScreen(store, s.computer, onBack = ::back)
                    is Screen.Terminal -> TerminalScreen(store, s, onBack = ::back, onPair = { open(Screen.Pair) })
                }
            }

            val computer = remember { store.computers().let { all -> all.firstOrNull { it.id == store.current } ?: all.firstOrNull() } }
            val look = Desks.of(computer?.id)
            Preloader(
                starting,
                if (computer == null) listOf(Step("your settings", true), Step("ready to add a computer", true))
                else listOf(
                    Step("your settings", true),
                    Step(if (look.problem != null && look.desk == null) "${computer.name} didn't answer" else "reaching ${computer.name}", look.settled),
                    Step(look.desk?.let { d -> d.sessions.size.let { "$it session${if (it == 1) "" else "s"}" } } ?: "your sessions", look.settled),
                ),
            ) { starting = false }
        }

        // From the "new version" notification: look now, and offer it.
        LaunchedEffect(pendingUpdate) {
            if (pendingUpdate) {
                pendingUpdate = false
                Updates.check(this@MainActivity, store, manual = true)
            }
        }

        // A new version: offered in a popup when the app opens, and every few hours while it's open.
        val lifecycle = LocalLifecycleOwner.current.lifecycle
        LaunchedEffect(Unit) {
            lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
                while (true) {
                    Updates.checkNow(this@MainActivity, store)
                    delay(15 * 60 * 1000L)
                }
            }
        }
        Updates.offer?.takeIf { !starting }?.let { r ->
            UpdateDialog(
                r, Updates.installed(this),
                onSkip = { store.skipVersion = r.version; Updates.offer = null },
                onClose = { Updates.offer = null },
            )
        }
    }

    companion object {
        const val EXTRA_COMPUTER = "computer"
        const val EXTRA_TERMINAL = "terminal"
        const val EXTRA_TITLE = "title"
        const val EXTRA_APP = "app"
        const val EXTRA_STATUS = "status"
        const val EXTRA_UPDATE = "update"

        /** Away for longer than this (ms) locks it again. */
        private const val LOCK_AFTER = 30_000L
    }
}
