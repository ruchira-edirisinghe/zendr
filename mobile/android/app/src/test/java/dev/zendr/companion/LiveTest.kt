package dev.zendr.companion

import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Assume.assumeTrue
import org.junit.Test

/**
 * The phone's own client against a real Zendr: run with ZENDR_LIVE_LINK (the pairing link from
 * `herdr-app do remote.pair`) and ZENDR_LIVE_TERMINAL (a scratch shell it may type into).
 * With ZENDR_LIVE_LONG (a long Claude Code session in full screen) it's read back to its start too.
 * Skipped otherwise.
 */
class LiveTest {
    private val link: String? = System.getenv("ZENDR_LIVE_LINK")
    private val terminal: String? = System.getenv("ZENDR_LIVE_TERMINAL")

    @Test fun pairsReadsAndTypes(): Unit = runBlocking {
        assumeTrue("set ZENDR_LIVE_LINK and ZENDR_LIVE_TERMINAL", link != null && terminal != null)
        val c = Computer.fromLink(link!!)!!

        val hello = Api.hello(null, c)
        assertEquals("zendr", hello.getString("app"))

        val sessions = Api.state(null, c).flatMap { it.sessions }
        assertTrue("the scratch terminal is listed", sessions.any { it.terminal == terminal })

        val marker = "zendr-phone-${System.currentTimeMillis()}"
        Api.send(null, c, terminal!!, "echo $marker")
        var seen = false
        repeat(20) {
            if (!seen && Api.read(null, c, terminal).lines().count { it.contains(marker) } >= 2) seen = true
            if (!seen) delay(300)
        }
        assertTrue("the echo came back on the screen", seen)

        Api.keys(null, c, terminal, listOf("enter"))
        Api.focus(null, c, terminal)
    }

    @Test fun theDeskComesAndWaitsForAChange(): Unit = runBlocking {
        assumeTrue("set ZENDR_LIVE_LINK and ZENDR_LIVE_TERMINAL", link != null && terminal != null)
        val c = Computer.fromLink(link!!)!!
        val desk = Api.desk(null, c, null, 0)!!
        assertTrue("a Zendr that sends its desk", desk.live && desk.rev != null)
        val s = desk.session(terminal!!)!!
        assertTrue("its theme", Tones.of(desk.theme) != null)

        // Something queued shows up in the desk while it's being waited for, and goes again.
        val waiting = async { Api.desk(null, c, desk.rev, Desks.WAIT) }
        delay(800)
        val said = "zendr-phone-${System.currentTimeMillis()}"
        Api.queue(null, c, s, said, System.currentTimeMillis() + 3_600_000)
        var after = waiting.await()!!
        // Something else may have changed first.
        repeat(5) { if (after.queue?.get(terminal).orEmpty().none { it.text == said }) Api.desk(null, c, after.rev, 5)?.let { d -> after = d } }
        val item = after.queue!!.getValue(terminal).single { it.text == said }
        Api.unqueue(null, c, terminal, item.id)
        assertTrue(Api.desk(null, c, null, 0)!!.queue!![terminal].orEmpty().none { it.id == item.id })

        // How Claude starts is one setting, there and here.
        Api.launch(null, c, !desk.team, desk.skip)
        assertEquals(!desk.team, Api.desk(null, c, null, 0)!!.team)
        Api.launch(null, c, desk.team, desk.skip)

        // A shell started from here is in the list.
        val made = Api.start(null, c, desk.yours.first().id, null, false, false)
        assertTrue("the new terminal's address", made != null)
        repeat(10) { if (Api.desk(null, c, null, 0)!!.session(made!!) == null) delay(300) }
        assertTrue(Api.desk(null, c, null, 0)!!.session(made!!) != null)
        Api.send(null, c, made, "exit")
    }

    @Test fun aTerminalTakesThisPhonesSizeAndGetsItsOwnBack(): Unit = runBlocking {
        assumeTrue(link != null && terminal != null)
        val c = Computer.fromLink(link!!)!!
        val its = Api.screen(null, c, terminal!!)
        val here = Api.screen(null, c, terminal, fit = Fit(52, 44), claim = true)
        assertEquals(true, here.fit)
        assertEquals(52 to 44, here.cols to here.rows)
        Api.left(null, c, terminal)
        delay(400)
        assertEquals(its.cols to its.rows, Api.screen(null, c, terminal).let { it.cols to it.rows })
    }

    @Test fun aLongSessionIsReadBackToItsStart(): Unit = runBlocking {
        val long = System.getenv("ZENDR_LIVE_LONG")
        assumeTrue(link != null && long != null)
        val c = Computer.fromLink(link!!)!!
        Api.screen(null, c, long!!, fit = Fit(52, 44), claim = true)
        delay(1500)
        val newest = Api.screen(null, c, long, fit = Fit(52, 44))
        assertTrue("full screen", newest.full)
        fun of(text: String) = Ansi.lines(text, Palette.Default)
        val r = Reader(of(newest.text).dropLastWhile { it.text.isBlank() }, newest.rows) { steps, times -> Api.scroll(null, c, long, steps, times).map { of(it) } }
        val began = System.currentTimeMillis()
        kotlinx.coroutines.withTimeout(60_000) { r.more(Int.MAX_VALUE / 2) {} }
        println("read ${r.lines.size} lines in ${System.currentTimeMillis() - began} ms")
        assertTrue(r.start)
        assertTrue("more than a screen", r.lines.size > 3 * newest.rows)
        assertTrue("its first lines: ${r.lines.take(12).joinToString(" | ") { it.text.trim() }}", r.lines.take(14).any { it.text.contains("Claude Code") })
        assertTrue("nothing left out", r.lines.none { it.text == "   \u2026" })
        Api.newest(null, c, long)
        delay(1200)
        assertEquals("back at the newest", of(newest.text).take(20).map { it.text.trimEnd() }, of(Api.screen(null, c, long, fit = Fit(52, 44)).text).take(20).map { it.text.trimEnd() })
        Api.left(null, c, long)
    }

    @Test fun aWrongTokenIsRefused(): Unit = runBlocking {
        assumeTrue(link != null)
        val c = Computer.fromLink(link!!)!!.copy(token = "0".repeat(48))
        try {
            Api.hello(null, c)
            fail("a wrong token was answered")
        } catch (e: ApiError) {
            assertTrue(e.unpaired)
        }
    }

    @Test fun aMissingTerminalSaysSo(): Unit = runBlocking {
        assumeTrue(link != null)
        val c = Computer.fromLink(link!!)!!
        try {
            Api.read(null, c, "t-does-not-exist")
            fail("read a terminal that doesn't exist")
        } catch (e: ApiError) {
            assertTrue(e.message!!, e.message!!.contains("no terminal"))
        }
    }
}
