package dev.zendr.companion

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.graphics.Canvas
import androidx.compose.ui.platform.ViewRootForTest
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isRoot
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.hasScrollToNodeAction
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * The app's screens as you use them, against a pretend Zendr, on this computer. With ZENDR_SHOTS
 * set to a folder each place is also saved as a picture, light and dark.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w412dp-h892dp-xhdpi")
class ScreensTest {
    @get:Rule val compose = createEmptyComposeRule()

    private val zendr = FakeZendr()
    private val context get() = ApplicationProvider.getApplicationContext<Context>()
    private val store get() = Store(context)
    private var look = "dark"

    @Before fun start() {
        context.getSharedPreferences("zendr", 0).edit().clear().commit()
        store.updateCheckedAt = System.currentTimeMillis()
        zendr.start()
    }

    @After fun stop() {
        Desks.release("app")
        zendr.stop()
    }

    private fun wait(text: String, ms: Long = 15_000) = try {
        compose.waitUntil(ms) { compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty() }
    } catch (e: Throwable) {
        shot("failed", still = false)
        throw AssertionError("\"$text\" never showed", e)
    }
    private fun gone(text: String, ms: Long = 15_000) = compose.waitUntil(ms) { compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isEmpty() }
    private fun tap(text: String) = compose.onAllNodesWithText(text).onFirst().performClick()
    private fun tapOn(description: String) = compose.onNodeWithContentDescription(description).performClick()

    private fun shot(name: String, still: Boolean = true) {
        val to = System.getenv("ZENDR_SHOTS") ?: return
        if (still) compose.waitForIdle()
        // Its windows one over the other (a sheet or a box is its own), drawn straight into a picture.
        val views = compose.onAllNodes(isRoot()).fetchSemanticsNodes().map { (it.root as ViewRootForTest).view.rootView }.distinct()
        compose.runOnUiThread {
            val all = Bitmap.createBitmap(views[0].width, views[0].height, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(all)
            views.forEachIndexed { i, v ->
                if (i > 0) canvas.drawColor(0x66000000)
                val at = IntArray(2).also(v::getLocationOnScreen)
                canvas.save()
                canvas.translate(at[0].toFloat(), at[1].toFloat())
                v.draw(canvas)
                canvas.restore()
            }
            File(to, "$look-$name.png").outputStream().use { all.compress(Bitmap.CompressFormat.PNG, 100, it) }
        }
    }

    private fun paired(theme: String, block: () -> Unit) {
        look = theme
        store.add(Computer.fromLink(zendr.link)!!)
        store.theme = theme
        ActivityScenario.launch(MainActivity::class.java).use { block() }
    }

    private fun tour() {
        compose.mainClock.autoAdvance = false
        for (ms in listOf(420L, 600L)) { compose.mainClock.advanceTimeBy(ms); shot("0-start-$ms") }
        compose.mainClock.autoAdvance = true
        wait("Needs you")
        gone("your settings")
        wait("web-shop")
        shot("1-sessions")

        tap("New session")
        wait("Which Claude")
        shot("2-new")
        tap("TeamClaude")
        compose.onAllNodesWithText("Skip asking").onFirst().performClick()
        compose.waitUntil(5000) { zendr.got("/api/launch", "\"team\":true", "\"skip\":true") }
        shot("2-new-skip")
        compose.onAllNodesWithText("Start Claude Code").onLast().performClick()
        compose.waitUntil(8000) { zendr.got("/api/start", "\"agent\":\"claude\"", "\"space\":\"sp1\"", "\"team\":true") }
        wait("localhost")
        tapOn("Back")

        wait("Writing the checkout tests")
        compose.onAllNodes(hasText("Writing the checkout tests", substring = true)).onFirst().performClick()
        wait("18 of 32")
        shot("3-terminal")
        tapOn("Back")

        tap("Hub")
        wait("Start the coordinator")
        shot("4-hub")
        tap("Start the coordinator")
        wait("What do you want done?")
        compose.onNode(hasSetTextAction()).performTextInput("Ship the checkout")
        tapOn("Send")
        compose.waitUntil(8000) { zendr.got("/api/send", "Ship the checkout", "\"t9\"") }
        shot("5-coordinator")

        tap("Alerts")
        wait("Codex needs you")
        shot("6-alerts")
        tap("Settings")
        compose.waitUntil(8000) { zendr.got("/api/inbox", "n1") }
        shot("7-settings")
        tap("Sessions")
        wait("Codex")
            }

    @Test fun theDarkOne() = paired("dark") { tour() }

    @Test fun theLightOne() = paired("light") { tour() }

    @Test fun theComputersOwnColours() = paired("computer") {
        wait("Needs you")
        gone("your settings")
        assertTrue(Appearance.computer!!.dark)
        shot("1-sessions")
    }

    @Test fun anAnswerIsGivenFromTheList() = paired("dark") {
        wait("Always")
        gone("your settings")
        tap("Always")
        compose.waitUntil(8000) { zendr.got("/api/keys", "\"t2\"", "[\"2\"]") }
        wait("Said")
        // The computer says it went on: its card goes, without the phone asking.
        zendr.status("t2", "working")
        gone("Always")
    }

    @Test fun aQuestionIsAnsweredOnItsScreen() = paired("dark") {
        wait("Wants to run")
        gone("your settings")
        tap("Wants to run npm test in web-shop.")
        wait("Choose an answer")
        shot("8-question")
        compose.onAllNodesWithText("No, tell it what to do instead").onLast().performClick()
        compose.waitUntil(8000) { zendr.got("/api/keys", "\"t2\"", "[\"3\"]") }
        tapOn("More keys")
        tapOn("Shift Tab")
        compose.waitUntil(8000) { zendr.got("/api/keys", "shift+tab") }
        shot("8-keys")
    }

    @Test fun aQuestionWithoutNumbersHasItsButtonsToo() = paired("dark") {
        wait("Needs you")
        gone("your settings")
        zendr.change { getJSONObject("asks").put("t4", org.json.JSONArray("""[{"id":"menu:No, exit","text":"No, exit","label":"No"},{"id":"menu:Yes, I trust this folder","text":"Yes, I trust this folder","label":"Yes"}]""")) }
        zendr.status("t4", "blocked")
        compose.onAllNodes(hasScrollToNodeAction()).onFirst().performScrollToNode(hasText("Fixed the login redirect", substring = true))
        compose.onAllNodes(hasText("Fixed the login redirect", substring = true)).onFirst().performClick()
        wait("Choose an answer")
        wait("Yes, I trust this folder")
        shot("8-trust")
        assertEquals("its key isn't one to read", 0, compose.onAllNodesWithText("menu:", substring = true).fetchSemanticsNodes().size)
        tap("Yes, I trust this folder")
        compose.waitUntil(8000) { zendr.got("/api/answer", "\"t4\"", "menu:Yes, I trust this folder") }
    }

    private fun openStory() {
        wait("Needs you")
        gone("your settings")
        compose.onAllNodes(hasScrollToNodeAction()).onFirst().performScrollToNode(hasText("Fixed the login redirect", substring = true))
        compose.onAllNodes(hasText("Fixed the login redirect", substring = true)).onFirst().performClick()
        wait("Step 600 of the login work")
    }

    @Test fun aTerminalHasThePhonesWidthAndGivesItBack() = paired("dark") {
        openStory()
        compose.waitUntil(8000) { zendr.fit != null }
        val (cols, rows) = zendr.fit!!.split('x').map { it.toInt() }
        assertTrue("$cols by $rows", cols in 40..70 && rows in 25..70)
        shot("13-width")
        // Someone types on the computer: it has its size back, and the phone can take it again.
        zendr.taken = true
        wait("In use on the computer")
        shot("13-taken")
        tap("Fit it to this phone")
        gone("In use on the computer")
        assertTrue(!zendr.taken)
        tapOn("Back")
        compose.waitUntil(8000) { zendr.got("/api/left", "\"t4\"") }
    }

    @Test fun aFullScreenIsSwipedToItsStartAndBack() = paired("dark") {
        openStory()
        // Nothing above it to scroll to: pulling it down reads what came before.
        compose.onAllNodes(hasText("Step 590 of the login work", substring = true)).onFirst().performTouchInput { down(center); repeat(8) { moveBy(androidx.compose.ui.geometry.Offset(0f, 60f)) }; up() }
        compose.waitUntil(8000) { zendr.got("/api/scroll", "\"t4\"") }
        compose.waitUntil(8000) { compose.onAllNodesWithText("Step 600 of the login work", substring = true).fetchSemanticsNodes().isEmpty() || compose.onAllNodes(hasContentDescription("Jump to the newest")).fetchSemanticsNodes().isNotEmpty() }
        shot("14-back")
        tapOn("Go to the start")
        wait("The very first line", 20_000)
        wait("The start of this session.")
        shot("14-start")
        tapOn("Jump to the newest")
        compose.waitUntil(8000) { zendr.got("/api/scroll", "\"end\":true") }
        wait("Step 600 of the login work")
        gone("The very first line")
    }

    private fun chat(theme: String) = paired(theme) {
        wait("Needs you")
        gone("your settings")
        tap("Hub")
        wait("Session chat")
        shot("15-hub")
        tap("Session chat")
        wait("Lowercase works")
        wait("Today")
        shot("15-chat")
        compose.onNode(hasSetTextAction()).performTextInput("How is it going?")
        tapOn("Send")
        compose.waitUntil(8000) { zendr.got("/api/say", "How is it going?", "[\"coordinator\"]") }
        wait("How is it going?")
        compose.onAllNodesWithText("tester").onFirst().performClick()
        gone("Start with the cart totals")
        shot("15-one")
    }

    @Test fun theSessionsChatIsReadAndJoined() = chat("dark")

    @Test fun theSessionsChatInLight() = chat("light")

    @Test fun workIsQueuedAndTakenBack() = paired("dark") {
        wait("Writing the checkout tests")
        gone("your settings")
        tap("Hub")
        wait("Start the coordinator")
        compose.onAllNodes(hasScrollToNodeAction()).onFirst().performScrollToNode(hasText("Then update the README"))
        tapOn("Take back: Then update the README")
        compose.waitUntil(8000) { zendr.got("/api/queue", "\"remove\":\"q1\"", "\"t1\"") }
        compose.onAllNodes(hasText("Queue another")).onFirst().performScrollTo().performClick()
        wait("Queue for Claude Code")
        compose.onNode(hasContentDescription("What to queue")).performTextInput("Then deploy it")
        shot("9-queue")
        tap("Queue it")
        compose.waitUntil(8000) { zendr.got("/api/queue", "Then deploy it", "\"t1\"") }
    }

    @Test fun anOlderZendrStillListsItsSessions() {
        zendr.older = true
        paired("dark") {
            wait("is older than this app")
            wait("Needs you")
            assertEquals(0, compose.onAllNodesWithText("New session").fetchSemanticsNodes().size)
        }
    }

    private fun first(theme: String) {
        look = theme
        store.theme = theme
        ActivityScenario.launch(MainActivity::class.java).use {
            wait("Your terminals, wherever you are")
            gone("your settings")
            shot("10-first")
            tap("Add a computer")
            wait("Scan the code it shows", 15_000)
            shot("11-pair")
        }
    }

    @Test fun theIcon() {
        val icon = context.getDrawable(R.mipmap.ic_launcher)!!
        val picture = Bitmap.createBitmap(432, 432, Bitmap.Config.ARGB_8888)
        icon.setBounds(0, 0, 432, 432)
        icon.draw(Canvas(picture))
        System.getenv("ZENDR_SHOTS")?.let { to -> File(to, "icon.png").outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) } }
        assertTrue("it's drawn", picture.getPixel(216, 216) ushr 24 == 0xff)
    }

    @Test fun beforeTheFirstComputer() = first("dark")

    @Test fun beforeTheFirstComputerInLight() = first("light")

    @Test fun aLinkPairsAndABadOneIsExplained() {
        look = "dark"
        val bad = Intent(Intent.ACTION_VIEW, Uri.parse("zendr://pair?v=1&hosts=127.0.0.1")).setClass(context, MainActivity::class.java)
        ActivityScenario.launch<MainActivity>(bad).use { wait("isn't a Zendr pairing code") }
        val good = Intent(Intent.ACTION_VIEW, Uri.parse(zendr.link)).setClass(context, MainActivity::class.java)
        ActivityScenario.launch<MainActivity>(good).use {
            wait("web-shop")
            wait("Its code is 012345")
        }
        assertEquals("TEST-PC", store.computers().single().name)
    }

    @Test fun everySettingIsThere() = paired("dark") {
        wait("Needs you")
        gone("your settings")
        tap("Settings")
        wait("Look")
        for (what in listOf("Alert me", "Add a computer", "Text size", "Keep the screen on", "Lock Zendr", "About", "Ruchira Edirisinghe", "Iddhi Sulakshana", "Leo Felcianas", "Herdr", "cmux", "Warp", "iroh", "Lucide", "Notices", "More about Zendr")) compose.onAllNodesWithText(what).onFirst().performScrollTo()
        shot("7-settings-end")
        compose.onAllNodesWithText("The Herdr community").onFirst().performScrollTo().performClick()
        wait("jkuepker")
        shot("7-settings-credits")
        compose.onAllNodesWithText("More about Zendr").onFirst().performScrollTo().performClick()
        wait("in your pocket")
        Thread.sleep(300)
        shot("12-about")
    }
}
