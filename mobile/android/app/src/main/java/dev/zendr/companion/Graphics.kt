package dev.zendr.companion

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.withFrameNanos
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin

/** The dragon as squares, each in its colour: how it builds itself, as on the computer. */
private class Dot(val x: Int, val y: Int, val color: Color, val at: Float)

private const val GRID = 40
private var dots: List<Dot>? = null

private fun dots(context: Context): List<Dot> = dots ?: run {
    val whole = BitmapFactory.decodeResource(context.resources, R.drawable.zendr_logo)
    val small = Bitmap.createScaledBitmap(whole, GRID, GRID, true)
    val made = mutableListOf<Dot>()
    for (y in 0 until GRID) for (x in 0 until GRID) {
        val p = small.getPixel(x, y)
        if ((p ushr 24) <= 96) continue
        // From the bottom left up, each with a little luck of its own.
        val sweep = (x + (GRID - y)) / (2f * GRID)
        val luck = abs((x * 73_856_093) xor (y * 19_349_663)) % 1000 / 1000f
        made += Dot(x, y, Color(p or (0xff shl 24)), sweep * 0.72f + luck * 0.28f)
    }
    made.also { dots = it }
}

/** The dragon, [built] (0 to 1) of the way there: squares fall into place lit up, then take their colour. */
@Composable
fun PixelDragon(size: Dp, built: Float, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val all = remember { dots(context) }
    val glow = tones.accent
    Canvas(modifier.size(size)) {
        val cell = this.size.width / GRID
        for (d in all) {
            val t = ((built - d.at * 0.75f) / 0.25f).coerceIn(0f, 1f)
            if (t <= 0f) continue
            val drop = cell * 4f * (1 - t) * (1 - t)
            // A hair over its cell, so the finished mark has no seams.
            drawRect(lerp(glow, d.color, t), Offset(cell * d.x, cell * d.y - drop), Size(cell + 0.6f, cell + 0.6f), alpha = t)
        }
    }
}

/** 0 to 1 and round again every [ms]. */
@Composable
fun turning(ms: Int, label: String = "turning"): Float {
    val turn = rememberInfiniteTransition(label)
    val v by turn.animateFloat(0f, 1f, infiniteRepeatable(tween(ms, easing = LinearEasing)), label = label)
    return v
}

/** Up and down between [from] and [to], for things that breathe. */
@Composable
fun breathing(from: Float, to: Float, ms: Int = 1100): Float {
    val turn = rememberInfiniteTransition("breathing")
    val v by turn.animateFloat(from, to, infiniteRepeatable(tween(ms), RepeatMode.Reverse), label = "breathing")
    return v
}

private fun DrawScope.glow(color: Color, at: Offset, radius: Float) =
    drawCircle(Brush.radialGradient(listOf(color.copy(alpha = 0.26f), color.copy(alpha = 0f)), at, radius), radius, at)

/** A phone's outline with a prompt on it, its middle at [at]. */
private fun DrawScope.phone(at: Offset, u: Float, t: Tones, caret: Float) {
    val w = 38 * u
    val h = 68 * u
    val o = at - Offset(w / 2, h / 2)
    drawRoundRect(t.card, o, Size(w, h), CornerRadius(10 * u))
    drawRoundRect(t.muted, o, Size(w, h), CornerRadius(10 * u), style = Stroke(2.6f * u))
    drawLine(t.muted, o + Offset(w / 2 - 5 * u, h - 7 * u), o + Offset(w / 2 + 5 * u, h - 7 * u), 2.4f * u, StrokeCap.Round)
    // A question, and its three answers in their colours.
    drawLine(t.dim, o + Offset(8 * u, 13 * u), o + Offset(27 * u, 13 * u), 2.6f * u, StrokeCap.Round)
    drawLine(t.dim, o + Offset(8 * u, 20 * u), o + Offset(20 * u, 20 * u), 2.6f * u, StrokeCap.Round)
    listOf(t.done, t.accent, t.blocked).forEachIndexed { i, c ->
        drawRoundRect(c.copy(alpha = if (i == 0) 0.55f + 0.45f * caret else 0.55f), o + Offset(8 * u, (28 + i * 9) * u), Size(22 * u, 5.6f * u), CornerRadius(2.8f * u))
    }
}

/** A laptop's outline with a terminal on it, its middle at [at]. */
private fun DrawScope.computer(at: Offset, u: Float, t: Tones, caret: Float) {
    val w = 78 * u
    val h = 50 * u
    val o = at - Offset(w / 2, h / 2 + 4 * u)
    drawRoundRect(t.card, o, Size(w, h), CornerRadius(7 * u))
    drawRoundRect(t.muted, o, Size(w, h), CornerRadius(7 * u), style = Stroke(2.6f * u))
    drawLine(t.muted, o + Offset(-8 * u, h + 6 * u), o + Offset(w + 8 * u, h + 6 * u), 3.4f * u, StrokeCap.Round)
    // The sidebar, and lines of a terminal.
    drawLine(t.line, o + Offset(20 * u, 5 * u), o + Offset(20 * u, h - 5 * u), 1.6f * u)
    listOf(t.working, t.done, t.blocked).forEachIndexed { i, c -> drawCircle(c, 2.4f * u, o + Offset(11 * u, (12 + i * 10) * u)) }
    drawLine(t.dim, o + Offset(28 * u, 12 * u), o + Offset(58 * u, 12 * u), 2.6f * u, StrokeCap.Round)
    drawLine(t.dim, o + Offset(28 * u, 21 * u), o + Offset(48 * u, 21 * u), 2.6f * u, StrokeCap.Round)
    drawLine(t.done, o + Offset(28 * u, 31 * u), o + Offset(32 * u, 34 * u), 2.4f * u, StrokeCap.Round)
    drawLine(t.done, o + Offset(32 * u, 34 * u), o + Offset(28 * u, 37 * u), 2.4f * u, StrokeCap.Round)
    drawRoundRect(t.accent.copy(alpha = caret), o + Offset(38 * u, 30 * u), Size(5 * u, 8.5f * u), CornerRadius(1.2f * u))
}

/** The phone and the computer, and what goes between them wherever the two are. */
@Composable
fun LinkArt(modifier: Modifier = Modifier, width: Dp = 280.dp) {
    val t = tones
    val go = turning(2600, "link")
    val caret = breathing(0.25f, 1f, 620)
    Canvas(modifier.size(width, width * 0.48f)) {
        val u = size.width / 280f
        val mid = size.height / 2
        val left = Offset(46 * u, mid)
        val right = Offset(size.width - 62 * u, mid)
        glow(t.accent, Offset(size.width / 2, mid), size.height * 0.5f)
        val from = left.x + 30 * u
        val to = right.x - 56 * u
        // Two ways: what the computer shows goes over, what you answer comes back.
        for (i in 0..1) {
            val y = mid + (if (i == 0) -9 else 9) * u
            drawLine(t.line, Offset(from, y), Offset(to, y), 2.2f * u, StrokeCap.Round)
            for (k in 0..2) {
                val p = (go + k / 3f) % 1f
                val x = if (i == 0) to + (from - to) * p else from + (to - from) * p
                val shine = sin(p * PI).toFloat()
                drawCircle(if (i == 0) t.accent else t.done, (2.2f + 1.6f * shine) * u, Offset(x, y), alpha = shine)
            }
        }
        // The key it's all locked with.
        val c = Offset((from + to) / 2, mid)
        drawCircle(t.canvas, 15 * u, c)
        drawCircle(t.card, 13 * u, c)
        drawRoundRect(t.accent, c + Offset(-5.5f * u, -1.5f * u), Size(11 * u, 8.5f * u), CornerRadius(2 * u))
        drawArc(t.accent, 180f, 180f, false, c + Offset(-3.6f * u, -6.5f * u), Size(7.2f * u, 9 * u), style = Stroke(2 * u))
        phone(left, u, t, caret)
        computer(right, u, t, caret)
    }
}

/** An empty terminal that waits: for "nothing runs there". */
@Composable
fun IdleArt(size: Dp = 150.dp) {
    val t = tones
    val caret = breathing(0.1f, 1f, 620)
    Canvas(Modifier.size(size, size * 0.72f)) {
        val u = this.size.width / 150f
        glow(t.accent, center, this.size.height * 0.5f)
        val o = Offset(17 * u, 12 * u)
        val s = Size(116 * u, 82 * u)
        drawRoundRect(t.card, o, s, CornerRadius(12 * u))
        drawRoundRect(t.line, o, s, CornerRadius(12 * u), style = Stroke(2 * u))
        listOf(t.blocked, t.working, t.done).forEachIndexed { i, c -> drawCircle(c, 3 * u, o + Offset((13 + i * 10) * u, 13 * u)) }
        drawLine(t.line, o + Offset(0f, 25 * u), o + Offset(s.width, 25 * u), 1.6f * u)
        drawLine(t.done, o + Offset(14 * u, 41 * u), o + Offset(20 * u, 47 * u), 3 * u, StrokeCap.Round)
        drawLine(t.done, o + Offset(20 * u, 47 * u), o + Offset(14 * u, 53 * u), 3 * u, StrokeCap.Round)
        drawRoundRect(t.accent.copy(alpha = caret), o + Offset(29 * u, 40 * u), Size(8 * u, 14 * u), CornerRadius(2 * u))
    }
}

/** The dragon with its agents going round it, for the hub. */
@Composable
fun HubArt(size: Dp = 116.dp, busy: Boolean = false) {
    val t = tones
    val go = turning(if (busy) 5200 else 11_000, "hub")
    Box(Modifier.size(size), contentAlignment = Alignment.Center) {
        Canvas(Modifier.fillMaxSize()) {
            glow(t.accent, center, this.size.minDimension / 2)
            val r = this.size.minDimension * 0.42f
            drawCircle(t.line, r, style = Stroke(1.4f * density))
            listOf(t.working, t.done, t.accent).forEachIndexed { i, c ->
                val a = (go + i / 3f) * 2 * PI
                val at = center + Offset(cos(a).toFloat() * r, sin(a).toFloat() * r)
                drawCircle(t.canvas, 6.4f * density, at)
                drawCircle(c, 4.2f * density, at)
            }
        }
        ZendrLogo(size * 0.5f)
    }
}

/** A bell with its rings going out, for the alerts. */
@Composable
fun BellArt(size: Dp = 132.dp) {
    val t = tones
    val go = turning(2800, "bell")
    Canvas(Modifier.size(size)) {
        val u = this.size.width / 132f
        for (k in 0..1) {
            val p = (go + k / 2f) % 1f
            drawCircle(t.accent, (30 + 34 * p) * u, center, alpha = 0.32f * (1 - p), style = Stroke(1.8f * u))
        }
        drawCircle(t.card, 34 * u, center)
        drawCircle(t.line, 34 * u, center, style = Stroke(1.6f * u))
        val c = center + Offset(0f, -1 * u)
        drawArc(t.accent, 180f, 180f, true, c + Offset(-12 * u, -14 * u), Size(24 * u, 24 * u))
        drawRect(t.accent, c + Offset(-12 * u, -2.4f * u), Size(24 * u, 10 * u))
        drawRoundRect(t.accent, c + Offset(-16 * u, 6.4f * u), Size(32 * u, 4.4f * u), CornerRadius(2.2f * u))
        drawCircle(t.accent, 3.6f * u, c + Offset(0f, 15 * u))
        drawCircle(t.done, 6 * u, center + Offset(14 * u, -13 * u))
        drawCircle(t.card, 6 * u, center + Offset(14 * u, -13 * u), style = Stroke(2 * u))
    }
}

/** Seconds since it was first shown, every frame (stops at [until]). */
@Composable
fun seconds(until: Float = Float.MAX_VALUE): Float {
    var now by remember { mutableFloatStateOf(0f) }
    LaunchedEffect(Unit) {
        val from = withFrameNanos { it }
        while (now < until) withFrameNanos { now = (it - from) / 1e9f }
    }
    return now
}
