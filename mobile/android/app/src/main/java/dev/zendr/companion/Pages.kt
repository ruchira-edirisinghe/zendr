package dev.zendr.companion

import androidx.compose.ui.text.AnnotatedString

/**
 * Reading back in a program that scrolls itself (Claude Code in full screen): the computer turns
 * its wheel and sends the screens it shows, and these are joined into one history, each new one
 * onto the top of what was read. As the core does for `hc read` (stitch.rs).
 */
class Pages(first: List<AnnotatedString>, private val rows: Int) {
    enum class Joined {
        /** New rows came on top. */
        More,
        /** Nothing moved: the start, or a program that took its time. */
        Still,
        /** It's further down than the last: on the way back up to it. */
        Below,
        /** It can't be told how far this one is from the last. */
        Lost,
    }

    private var last = pad(first)

    /** Everything read so far, oldest first. */
    var lines: List<AnnotatedString> = last.dropLastWhile { it.text.isBlank() }
        private set

    /** How many rows the last one brought. */
    var gained = 0
        private set

    private fun pad(page: List<AnnotatedString>) =
        if (page.size >= rows) page.takeLast(rows) else page + List(rows - page.size) { AnnotatedString("") }

    /** One scroll further up. */
    fun add(screen: List<AnnotatedString>): Joined {
        val next = pad(screen)
        val before = ids(last)
        val after = ids(next)
        gained = 0
        if (before == after) return Joined.Still
        val (shift, anchor) = aligned(before, after) ?: return when {
            similar(before, after) -> Joined.Still
            aligned(after, before) != null -> Joined.Below
            else -> Joined.Lost
        }
        val at = ids(lines.take(rows)).indexOfFirst { it == before[anchor] }
        if (at < 0) return Joined.Lost
        val edge = anchor + shift
        // What both show comes from the newer one: a row pinned to the top hid some of it.
        lines = next.take(edge) + lines.drop(at)
        gained = edge - at
        last = next
        return if (gained > 0) Joined.More else Joined.Still
    }

    /** Goes on from [screen] though it isn't known what lies between. */
    fun after(screen: List<AnnotatedString>) {
        last = pad(screen)
        lines = last.dropLastWhile { it.text.isBlank() } + AnnotatedString("") + AnnotatedString("   …") + AnnotatedString("") + lines
    }

    private companion object {
        /** What a row says, to compare it by: no space at its end, no scrollbar. */
        fun ids(rows: List<AnnotatedString>): List<String> {
            val out = rows.map { it.text.trimEnd() }.toMutableList()
            var start = 0
            while (start < rows.size) {
                var end = start
                var track = false
                var thumb = false
                val width = out[start].length
                while (end < rows.size && out[end].length == width) {
                    when (out[end].lastOrNull()) {
                        '│' -> track = true
                        '┃', '█' -> thumb = true
                        else -> break
                    }
                    end++
                }
                if (end - start >= 3 && track && thumb) for (i in start until end) out[i] = out[i].dropLast(1).trimEnd()
                start = maxOf(end, start + 1)
            }
            return out
        }

        fun similar(a: List<String>, b: List<String>): Boolean {
            val pairs = a.zip(b).filter { (x, y) -> x.isNotEmpty() || y.isNotEmpty() }
            return pairs.isEmpty() || pairs.count { (x, y) -> x == y } * 100 >= pairs.size * 70
        }

        /**
         * How far [next] is above [previous], and a row that shows it: one that is there once in
         * each. Two distances that could be it are none.
         */
        fun aligned(previous: List<String>, next: List<String>): Pair<Int, Int>? {
            val inPrevious = previous.groupingBy { it }.eachCount()
            val inNext = next.groupingBy { it }.eachCount()
            var found: Pair<Int, Int>? = null
            for (shift in 1 until previous.size) {
                var both = 0
                var same = 0
                var anchor = -1
                for (i in 0 until previous.size - shift) {
                    val before = previous[i]
                    val after = next[i + shift]
                    if (before.isEmpty() || after.isEmpty()) continue
                    both++
                    if (before == after) {
                        same++
                        if (anchor < 0 && inPrevious[before] == 1 && inNext[after] == 1) anchor = i
                    }
                }
                if (anchor < 0 || same * 100 < both * 30) continue
                if (found != null) return null
                found = shift to anchor
            }
            return found
        }
    }
}

/**
 * How a screen is read back page by page: how far each turn of the wheel should go, and when it
 * has reached the start. [turn] asks the computer (steps up, times) and answers the screens.
 */
class Reader(first: List<AnnotatedString>, private val rows: Int, private val turn: suspend (steps: Int, times: Int) -> List<List<AnnotatedString>>) {
    private val pages = Pages(first, rows)
    private var steps = 3
    private var still = 0
    private var lost = 0
    val lines get() = pages.lines

    /** Nothing is above what was read. */
    var start = false
        private set

    /** Reads on until [want] more lines are there, or there are none. [grew] hears of each page. */
    suspend fun more(want: Int, grew: (List<AnnotatedString>) -> Unit) {
        val until = lines.size + want
        while (!start && lines.size < until) {
            val turned = steps
            var far = 0
            val screens = turn(turned, PAGES)
            if (screens.isEmpty()) return
            for ((i, screen) in screens.withIndex()) {
                when (pages.add(screen)) {
                    Pages.Joined.More -> { still = 0; lost = 0; far = maxOf(far, pages.gained) }
                    // A slow one looks like the start: it's believed the second time.
                    Pages.Joined.Still -> if (++still >= 2) start = true
                    Pages.Joined.Below -> still = 0
                    Pages.Joined.Lost -> {
                        lost++
                        if (lost > 2) { pages.after(screen); lost = 0 } else {
                            // Too far at once: back down to the last that fit, and up again in smaller steps.
                            turn(-turned, screens.size - i)
                            steps = maxOf(1, turned / 2)
                            break
                        }
                    }
                }
            }
            // About half a screen each time: fast, and enough in common to join them by.
            if (far > 0 && lost == 0) steps = (turned * (rows * 0.5f) / far).toInt().coerceIn(1, turned * 2).coerceAtMost(40)
            if (far > 0 || start) grew(lines)
        }
    }

    private companion object { const val PAGES = 3 }
}
