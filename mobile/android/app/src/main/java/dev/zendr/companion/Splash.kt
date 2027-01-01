package dev.zendr.companion

import androidx.compose.material3.Icon
import androidx.compose.ui.draw.rotate
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleOut
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** One thing the start waits for. */
data class Step(val text: String, val done: Boolean)

/** When the start may give way (seconds): not before it's drawn, and never kept from you for long. */
object Splashing {
    const val LEAST = 1.35f
    const val SKIP = 3f
    const val MOST = 9f
    /** The full bar stays this long before it opens. */
    const val HOLD = 0.24f

    fun far(steps: List<Step>): Float = if (steps.isEmpty()) 1f else steps.count { it.done } / steps.size.toFloat()

    fun over(now: Float, ready: Boolean, bar: Float): Boolean = now >= MOST || (ready && now >= LEAST && bar >= 0.995f)
}

/**
 * The start, as on the computer: the dragon builds itself, the name is typed, and it stays until
 * what it says it's doing is done and the bar is full. A tap goes on once it takes a while.
 */
@Composable
fun Preloader(show: Boolean, steps: List<Step>, onOver: () -> Unit) {
    AnimatedVisibility(show, enter = EnterTransition.None, exit = fadeOut(tween(300)) + scaleOut(tween(300), targetScale = 1.06f)) {
        val t = tones
        val now = seconds()
        val ready = steps.all { it.done }
        // It creeps on between steps, so it never looks stuck.
        val most = Splashing.far(steps)
        val creep = if (ready) 1f else most + (1f / maxOf(1, steps.size)) * 0.7f * (now / Splashing.MOST).coerceAtMost(1f)
        val bar by animateFloatAsState(minOf(creep, now / Splashing.LEAST), tween(200), label = "bar")
        val over by rememberUpdatedState(onOver)
        var full by remember { mutableStateOf(-1f) }
        LaunchedEffect(now) {
            if (Splashing.over(now, ready, bar)) {
                if (full < 0) full = now
                if (now - full >= Splashing.HOLD) over()
            }
        }
        Box(
            Modifier.fillMaxSize().background(t.canvas)
                .clickable(remember { MutableInteractionSource() }, indication = null) { if (now >= Splashing.SKIP) over() },
            contentAlignment = Alignment.Center,
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                PixelDragon(148.dp, (now / 0.95f).coerceIn(0f, 1f))
                Spacer(Modifier.height(26.dp))
                val name = "zendr"
                val typed = ((now - 0.2f) / 0.085f).toInt().coerceIn(0, name.length)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Glyphs.Next, null, tint = t.done, modifier = Modifier.size(30.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(name.take(typed), fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 28.sp, color = t.text)
                    Spacer(Modifier.width(3.dp))
                    val caret = typed < name.length || (now * 1.9f).toInt() % 2 == 0
                    Box(Modifier.size(12.dp, 26.dp).alpha(if (caret) 1f else 0f).background(t.accent, RoundedCornerShape(2.dp)))
                }
                Spacer(Modifier.height(26.dp))
                Box(Modifier.size(196.dp, 4.dp).clip(RoundedCornerShape(2.dp)).background(t.raised)) {
                    Box(Modifier.fillMaxWidth(bar.coerceIn(0f, 1f)).height(4.dp).background(t.accent, RoundedCornerShape(2.dp)))
                }
                Spacer(Modifier.height(18.dp))
                Column(Modifier.width(230.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) {
                    steps.forEachIndexed { i, s ->
                        val there = ((now - 0.35f - i * 0.12f) / 0.22f).coerceIn(0f, 1f)
                        Row(Modifier.alpha(there).padding(start = (8 * (1 - there)).dp), verticalAlignment = Alignment.CenterVertically) {
                            if (s.done) Icon(Glyphs.Tick, null, tint = t.done, modifier = Modifier.size(15.dp))
                            else Icon(Glyphs.Turning, null, tint = t.accent, modifier = Modifier.size(15.dp).rotate(now * 440f % 360f))
                            Spacer(Modifier.width(9.dp))
                            Text(s.text, fontFamily = Mono, fontSize = 13.sp, color = if (s.done) t.muted else t.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
            if (now >= Splashing.SKIP) Text(
                "Tap to go on", fontSize = 13.sp, color = t.dim,
                modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 48.dp).alpha(((now - Splashing.SKIP) / 0.4f).coerceIn(0f, 1f)),
            )
        }
    }
}
