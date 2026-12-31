package dev.zendr.companion

import androidx.compose.ui.graphics.Color
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The computer's desk in the phone's shape, and what's made of it: the alerts, the inbox, the look. */
class DeskTest {
    // What src/phone.rs answers.
    private val json = """
        {"rev":"ab12","coordinator":{"terminal":"t9","space":"sp9","always":true},
         "colors":{"space":{"sp1":"ansi6"},"agent":{}},
         "asks":{"t1":[{"id":"1","text":"Yes","label":"Yes"},{"id":"2","text":"No, and say why","label":"No"}]},
         "says":{"t1":"Wants to run npm test","t2":null},
         "queue":{"t2":{"name":"Codex","items":[{"id":"a","text":"then deploy"},{"id":"b","text":"later","at":5000,"failed":true}]}},
         "launch":{"team":true,"skip":false},"agents":[{"key":"claude","name":"Claude Code"}],
         "inbox":[{"id":"n1","at":2000,"terminal":"t1","space":"web","app":"claude-code","status":"blocked","title":"Needs you","body":"Run the tests","read":false},
                  {"id":"n2","at":1000,"terminal":"t2","space":"web","app":"codex","status":"done","title":"Finished","body":"","read":true}],
         "theme":{"dark":true,"colors":{"chrome":"#ff101010","foreground":"#ffffffff","accent":"#ff0a84ff"}},
         "spaces":[{"id":"sp1","name":"web","folder":"C:/x","machine":null,"active":true,"tabs":[{"id":"tb1","name":"1","terminals":[
             {"terminal":"t1","status":"blocked","app":"claude-code","name":null,"title":"Run the tests"},
             {"terminal":"t2","status":"working","app":"codex","name":null,"title":"codex"}]}]},
           {"id":"sp9","name":"Coordinator","tabs":[{"id":"tb9","name":"1","terminals":[{"terminal":"t9","status":"idle","app":"claude-code","name":null}]}]}]}
    """
    private fun desk(edit: JSONObject.() -> Unit = {}) = Desk.parse(JSONObject(json).apply(edit))
    private val pc = Computer("c1", "PC", listOf("a"), 1, "x")

    @Test fun readsTheWholeDesk() {
        val d = desk()
        assertTrue(d.live && d.always && d.team && !d.skip)
        assertEquals("ab12", d.rev)
        // The coordinator's space is the hub's, not one of yours.
        assertEquals(listOf("sp1"), d.yours.map { it.id })
        assertEquals("t9", d.session(d.coordinator!!)!!.terminal)
        val (claude, codex) = d.sessions
        assertEquals("Run the tests", claude.doing)
        assertNull("its own name again says nothing", codex.doing)
        assertEquals(listOf("1", "2"), d.answers(claude).map { it.key })
        assertEquals(emptyList<Answer>(), d.answers(claude.copy(status = "working")))
        assertEquals(mapOf("t1" to "Wants to run npm test"), d.says)
        assertEquals(listOf(Queued("a", "then deploy"), Queued("b", "later", 5000, true)), d.queue!!["t2"])
        assertNull("the queue turned off there", desk { put("queue", JSONObject.NULL) }.queue)
    }

    @Test fun theComputersInboxIsThePhones() {
        val before = listOf(Note(1, 1500, "done", "x", "", "other"), Note(2, 1800, "blocked", "old", "", "c1"))
        val now = Feed.merge(before, pc, desk().inbox, emptySet())
        assertEquals(listOf("Claude Code needs you", "x", "Codex finished"), now.map { it.title })
        assertEquals("Run the tests\nweb", now[0].text)
        assertEquals(listOf(false, true), listOf(now[0].read, now[2].read))
        // Read here before the computer heard of it, and one removed here: both stay so.
        val again = Feed.merge(now.map { it.copy(read = true) }, pc, desk().inbox, setOf("n2"))
        assertEquals(listOf("n1"), again.mapNotNull { it.entry })
        assertTrue(again[0].read)
        assertEquals(mapOf("c1" to listOf("n1", "n2")), Feed.entries(now))
        assertEquals(now, Feed.parse(Feed.encode(now)))
    }

    private fun with(status: String, asks: Boolean = true) = desk {
        getJSONArray("spaces").getJSONObject(0).getJSONArray("tabs").getJSONObject(0).getJSONArray("terminals").getJSONObject(0).put("status", status)
        if (!asks) put("asks", JSONObject())
    }

    @Test fun alertsComeOnceAndGoWhenAnswered() {
        val w = Watch()
        assertEquals("the first look only learns", emptyList<Alert>(), w.look(with("working")))
        assertEquals(emptyList<Alert>(), w.look(with("working")))
        // It asks; its answers come a moment later: the same alert again, quietly.
        val first = w.look(with("blocked", asks = false)).single() as Alert.Say
        assertTrue(first.kind == AlertKind.Needs && !first.again)
        assertTrue((w.look(with("blocked")).single() as Alert.Say).again)
        assertEquals(emptyList<Alert>(), w.look(with("blocked")))
        assertEquals(listOf(Alert.Gone("t1")), w.look(with("working")))
        assertEquals(AlertKind.Finished, (w.look(with("done")).single() as Alert.Say).kind)
        // A question whose terminal closed goes too.
        w.look(with("blocked"))
        assertTrue(Alert.Gone("t1") in w.look(desk { put("spaces", org.json.JSONArray()) }))
    }

    @Test fun quietHoursGoOverMidnight() {
        assertTrue(AlertSounds.quiet(23 * 60, 22 * 60, 7 * 60))
        assertTrue(AlertSounds.quiet(6 * 60 + 59, 22 * 60, 7 * 60))
        assertFalse(AlertSounds.quiet(7 * 60, 22 * 60, 7 * 60))
        assertTrue(AlertSounds.quiet(13 * 60, 12 * 60, 14 * 60))
        assertFalse(AlertSounds.quiet(15 * 60, 12 * 60, 14 * 60))
        assertEquals("07:05", hour(7 * 60 + 5))
    }

    @Test fun theStartWaitsForWhatItSays() {
        assertFalse("too soon to see", Splashing.over(0.5f, true, 1f))
        assertFalse("not there yet", Splashing.over(4f, false, 0.9f))
        assertFalse("the bar isn't full", Splashing.over(2f, true, 0.9f))
        assertTrue(Splashing.over(2f, true, 1f))
        assertTrue("never for long", Splashing.over(Splashing.MOST, false, 0.5f))
        assertEquals(0.5f, Splashing.far(listOf(Step("a", true), Step("b", false))))
    }

    @Test fun answersAreColouredByWhatTheyMean() {
        val t = Tones.Dark
        assertEquals(t.done, Replies.tone(t, "Yes", 0))
        assertEquals(t.accent, Replies.tone(t, "Yes, and don't ask again for npm", 1))
        assertEquals(t.blocked, Replies.tone(t, "No, tell it what to do", 2))
        assertTrue(Replies.tone(t, "Use Postgres", 0) != Replies.tone(t, "Use SQLite", 1))
    }

    @Test fun theComputersColoursCanBeRead() {
        val t = Tones.of(desk().theme)
        assertNotNull(t)
        assertTrue(t!!.dark)
        assertEquals(Color(0xFF0A84FF), t.accent)
        assertTrue("a card isn't lost on what's behind it", t.card != t.canvas)
        assertNull(Tones.of(null))
        for (look in listOf(Tones.Dark, Tones.Light)) {
            for (c in listOf(look.text, look.muted, look.dim, look.accent, look.working, look.blocked, look.done)) {
                assertTrue("$c on a card", Tones.contrast(c, look.card) >= 4f)
            }
            assertTrue(Tones.contrast(look.onFill, look.fill) >= 4f)
        }
    }
}
