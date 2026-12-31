package dev.zendr.companion

import android.Manifest
import android.app.NotificationManager
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.rule.GrantPermissionRule
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The whole app on a device against a fake Zendr (what src/remote.rs answers): pair from a
 * link, see who needs you, read a screen, answer it, press a key, and get the "needs you" alert.
 */
@RunWith(AndroidJUnit4::class)
class FlowTest {
    @get:Rule val compose = createEmptyComposeRule()

    @get:Rule val notifications: GrantPermissionRule =
        if (Build.VERSION.SDK_INT >= 33) GrantPermissionRule.grant(Manifest.permission.POST_NOTIFICATIONS) else GrantPermissionRule.grant()

    private val zendr = FakeZendr()
    private val context get() = InstrumentationRegistry.getInstrumentation().targetContext

    @Before fun start() {
        context.getSharedPreferences("zendr", 0).edit().clear().commit()
        zendr.start()
    }

    @After fun stop() {
        WatchService.stop(context)
        zendr.stop()
    }

    private fun waitForText(text: String, ms: Long = 15_000) =
        compose.waitUntil(ms) { compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty() }

    @Test fun pairsShowsWhoNeedsYouAndAnswers() {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(zendr.link)).setClass(context, MainActivity::class.java)
        ActivityScenario.launch<MainActivity>(intent).use {
            // Paired from the link and straight to its sessions: Codex is waiting.
            waitForText("Needs you")
            waitForText("Wants to run npm test")
            compose.onAllNodesWithText("Wants to run npm test in web-shop.").onFirst().performClick()

            // Its screen, then an answer typed and sent, then a quick key.
            waitForText("wants to run: npm test")
            compose.onNode(hasSetTextAction()).performTextInput("yes, run it")
            compose.onNodeWithContentDescription("Send").performClick()
            compose.waitUntil(10_000) { zendr.got("/api/send", "yes, run it", "\"t2\"") }
            compose.onNodeWithContentDescription("Escape").performClick()
            compose.waitUntil(10_000) { zendr.got("/api/keys", "esc") }

            // It asks a question: its choices are buttons, and one press answers it.
            waitForText("Choose an answer")
            compose.onAllNodesWithText("No, tell it what to do instead").onLast().performClick()
            compose.waitUntil(10_000) { zendr.got("/api/keys", "\"3\"") }

            // Back to the sessions; the computer is remembered.
            compose.onNodeWithContentDescription("Back").performClick()
            waitForText("web-shop")
            assertTrue(Store(context).computers().single().name == "TEST-PC")

            // Alert me: the service sees Claude go from working to needing you, and says so.
            compose.onAllNodesWithText("Settings").onFirst().performClick()
            waitForText("Alert me")
            compose.onAllNodesWithText("Alert me").onFirst().performClick()
            val nm = context.getSystemService(NotificationManager::class.java)
            // Wait for the service to be running, then give its first look (Claude is working)
            // time to land before Claude starts needing you.
            val started = System.currentTimeMillis() + 30_000
            while (System.currentTimeMillis() < started &&
                nm.activeNotifications.none { it.notification.extras.getString("android.title") == "Watching your agents" }
            ) Thread.sleep(250)
            // The desk changing makes the alerts look even while the app already follows it.
            zendr.change { put("says", org.json.JSONObject()) }
            Thread.sleep(4000)
            zendr.status("t1", "blocked")
            val deadline = System.currentTimeMillis() + 60_000
            var alerted = false
            while (!alerted && System.currentTimeMillis() < deadline) {
                alerted = nm.activeNotifications.any { it.notification.extras.getString("android.title") == "Claude Code needs you" }
                if (!alerted) Thread.sleep(1000)
            }
            assertTrue("a 'Claude Code needs you' notification", alerted)
        }
    }

    @Test fun aBadLinkIsExplained() {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse("zendr://pair?v=1&hosts=127.0.0.1")).setClass(context, MainActivity::class.java)
        ActivityScenario.launch<MainActivity>(intent).use {
            waitForText("isn't a Zendr pairing code")
        }
    }
}
