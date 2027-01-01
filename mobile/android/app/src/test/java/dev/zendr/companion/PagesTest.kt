package dev.zendr.companion

import androidx.compose.ui.text.AnnotatedString
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PagesTest {
    private fun of(vararg l: String) = l.map { AnnotatedString(it) }

    /** A program with its own history: [all] scrolls in the rows above a box that stays. */
    private class Program(val all: List<String>, val rows: Int, val perStep: Int, val pinned: Boolean = false) {
        var up = 0
        val room = rows - 3
        fun screen(): List<AnnotatedString> {
            val end = all.size - up
            val seen = all.subList(end - room, end).toMutableList()
            if (pinned && up > 0) seen[0] = "> what was asked"
            return (seen + listOf("-----", "> ", "  status $up")).map { AnnotatedString(it) }
        }
        fun turn(steps: Int, times: Int): List<List<AnnotatedString>> {
            val out = mutableListOf<List<AnnotatedString>>()
            repeat(times) {
                val was = up
                up = (up + steps * perStep).coerceIn(0, all.size - room)
                out += screen()
                if (was == up) return out
            }
            return out
        }
    }

    @Test fun `reads a whole history from the end to the start`() = runBlocking {
        for (pinned in listOf(false, true)) for (perStep in listOf(1, 3, 7)) {
            val all = (1..900).map { if (it % 7 == 0) "" else "line $it says something" }
            val p = Program(all, 40, perStep, pinned)
            val r = Reader(p.screen(), 40) { s, n -> p.turn(s, n) }
            var grew = 0
            r.more(200) { grew++ }
            assertTrue(grew > 0 && r.lines.size >= 240 && !r.start)
            r.more(Int.MAX_VALUE / 2) {}
            assertTrue(r.start)
            val read = r.lines.map { it.text }.dropLast(3)
            assertEquals(all.drop(if (pinned) 1 else 0), if (pinned) read.drop(1) else read)
        }
    }

    @Test fun `a wheel that goes too far is taken back and turned less`() = runBlocking {
        val all = (1..600).map { "row number $it" }
        val p = Program(all, 30, 11)
        val r = Reader(p.screen(), 30) { s, n -> p.turn(s, n) }
        r.more(Int.MAX_VALUE / 2) {}
        assertEquals(all, r.lines.map { it.text }.dropLast(3))
    }

    @Test fun `a timer that ticks isn't more to read, and another screen isn't joined`() {
        val page = of("a", "b", "c", "d", "e", "f", "g", "h", "12 s")
        val p = Pages(page, 9)
        assertEquals(Pages.Joined.Still, p.add(page.dropLast(1) + of("13 s")))
        assertEquals(Pages.Joined.Lost, p.add(of("q", "r", "s", "t", "u", "v", "w", "x", "y")))
        assertEquals(page.map { it.text }, p.lines.map { it.text })
    }

    @Test fun `a scrollbar at the edge doesn't hide what moved`() {
        fun bar(rows: List<String>, thumb: Int) = rows.mapIndexed { i, r -> AnnotatedString(r.padEnd(12) + if (i == thumb) "█" else "│") }
        val p = Pages(bar(listOf("c", "d", "e", "f", "g"), 4), 5)
        assertEquals(Pages.Joined.More, p.add(bar(listOf("a", "b", "c", "d", "e"), 0)))
        assertEquals("abcdefg", p.lines.joinToString("") { it.text.take(1) })
    }
}
