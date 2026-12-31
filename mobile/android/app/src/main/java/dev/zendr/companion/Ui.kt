package dev.zendr.companion

import android.view.HapticFeedbackConstants
import android.view.View
import androidx.compose.animation.Crossfade
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

val CARD = RoundedCornerShape(18.dp)
val CONTROL = RoundedCornerShape(12.dp)

/** A light tap under the finger, when that's on. */
fun View.tap(store: Store) {
    if (store.haptics) performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP)
}

/** Gives a little under the finger, and springs back. */
fun Modifier.press(shape: Shape, enabled: Boolean = true, label: String? = null, onClick: () -> Unit): Modifier = composed {
    val from = remember { MutableInteractionSource() }
    val down by from.collectIsPressedAsState()
    val size by animateFloatAsState(if (down) 0.965f else 1f, spring(Spring.DampingRatioMediumBouncy, Spring.StiffnessMediumLow), label = "press")
    scale(size).clip(shape).clickable(from, androidx.compose.material3.ripple(), enabled, label, Role.Button, onClick)
}

/** A card: what things sit on. */
@Composable
fun Card(modifier: Modifier = Modifier, color: Color = tones.card, onClick: (() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) {
    Column((if (onClick != null) modifier.fillMaxWidth().press(CARD, onClick = onClick) else modifier.fillMaxWidth().clip(CARD)).background(color), content = content)
}

@Composable
fun Title(text: String, modifier: Modifier = Modifier, count: Int? = null, color: Color = tones.muted) {
    Row(modifier.padding(start = 6.dp, top = 18.dp, bottom = 8.dp).semantics { heading() }, verticalAlignment = Alignment.CenterVertically) {
        Text(text, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = color)
        if (count != null) {
            Spacer(Modifier.width(7.dp))
            Text("$count", fontSize = 13.sp, color = tones.dim)
        }
    }
}

/** The one main button of a place. */
@Composable
fun PrimaryButton(text: String, modifier: Modifier = Modifier, enabled: Boolean = true, busy: Boolean = false, icon: ImageVector? = null, onClick: () -> Unit) {
    val t = tones
    val bg by animateColorAsState(if (enabled) t.text else t.raised, label = "primary")
    val ink = if (enabled) t.canvas else t.dim
    Row(
        modifier.heightIn(min = 50.dp).press(RoundedCornerShape(14.dp), enabled && !busy, onClick = onClick).background(bg).padding(horizontal = 20.dp, vertical = 13.dp),
        horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically,
    ) {
        if (busy) Turner(ink, 17.dp) else if (icon != null) Icon(icon, null, tint = ink, modifier = Modifier.size(19.dp))
        if (busy || icon != null) Spacer(Modifier.width(10.dp))
        Text(text, color = ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
    }
}

@Composable
fun QuietButton(text: String, modifier: Modifier = Modifier, color: Color = tones.text, enabled: Boolean = true, icon: ImageVector? = null, compact: Boolean = false, onClick: () -> Unit) {
    Row(
        modifier.heightIn(min = if (compact) 40.dp else 48.dp).press(if (compact) CONTROL else RoundedCornerShape(14.dp), enabled, onClick = onClick)
            .background(tones.raised).padding(horizontal = if (compact) 14.dp else 18.dp, vertical = if (compact) 9.dp else 12.dp),
        horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) {
            Icon(icon, null, tint = color, modifier = Modifier.size(17.dp))
            Spacer(Modifier.width(8.dp))
        }
        Text(text, color = if (enabled) color else tones.dim, fontSize = if (compact) 14.sp else 15.sp, fontWeight = FontWeight.Medium, textAlign = TextAlign.Center)
    }
}

/** What an answer means, as a colour: green goes ahead, blue goes ahead from now on, red doesn't. */
object Replies {
    private val NO = Regex("""^(no|deny|reject|cancel|stop|decline|abort)\b""", RegexOption.IGNORE_CASE)
    private val ALWAYS = Regex("""always|don.?t ask|do not ask|allow all|this session|auto-accept|\btrust\b""", RegexOption.IGNORE_CASE)
    private val YES = Regex("""^(yes|allow|approve|accept|proceed|continue|ok|run)\b""", RegexOption.IGNORE_CASE)

    fun tone(t: Tones, text: String, i: Int): Color = when {
        NO.containsMatchIn(text) -> t.blocked
        ALWAYS.containsMatchIn(text) -> t.accent
        YES.containsMatchIn(text) -> t.done
        else -> t.hues[listOf(4, 5, 2, 3)[i % 4]]
    }
}

/** The answers an agent waits for, each tinted by what it means. */
@Composable
fun AnswerChips(answers: List<Answer>, modifier: Modifier = Modifier, full: Boolean = false, onPick: (Answer) -> Unit) {
    val t = tones
    @Composable
    fun chip(a: Answer, i: Int, m: Modifier) {
        val c = Replies.tone(t, a.text, i)
        Row(
            m.heightIn(min = 44.dp).press(CONTROL, label = a.text) { onPick(a) }.background(c.copy(alpha = 0.15f)).border(1.dp, c.copy(alpha = 0.42f), CONTROL)
                .padding(horizontal = 10.dp, vertical = 9.dp),
            horizontalArrangement = if (full) Arrangement.Start else Arrangement.Center, verticalAlignment = Alignment.CenterVertically,
        ) {
            if (full) {
                Text(a.key, color = c, fontFamily = Mono, fontWeight = FontWeight.Bold, fontSize = 14.sp, modifier = Modifier.padding(start = 4.dp, end = 12.dp))
                Text(a.text, color = c, fontSize = 15.sp, fontWeight = FontWeight.Medium, maxLines = 3, overflow = TextOverflow.Ellipsis)
            } else {
                Text(a.label, color = c, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
    // In a line when they're short and few, else one under the other.
    if (full || answers.size > 4) Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(7.dp)) {
        answers.forEachIndexed { i, a -> chip(a, i, Modifier.fillMaxWidth()) }
    } else Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        answers.forEachIndexed { i, a -> chip(a, i, Modifier.weight(1f)) }
    }
}

/** A dot for a state; it breathes while an agent works. */
@Composable
fun StatusDot(status: String?, size: Dp = 9.dp, color: Color = tones.status(status)) {
    val a = if (status == "working") breathing(0.35f, 1f, 850) else 1f
    Box(Modifier.size(size).alpha(a).background(color, CircleShape))
}

@Composable
fun StatusPill(status: String?) {
    val c by animateColorAsState(tones.status(status), label = "pill")
    Row(Modifier.background(c.copy(alpha = 0.15f), CircleShape).padding(horizontal = 9.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        StatusDot(status, 6.dp, c)
        Spacer(Modifier.width(6.dp))
        Crossfade(status, label = "status") { Text(statusLabel(it), color = c, fontSize = 12.sp, fontWeight = FontWeight.SemiBold) }
    }
}

/** What a program is drawn as: its mark and its colour. */
private fun mark(app: String?): Pair<String, Color> = when (app) {
    "claude-code", "claude" -> "" to Color(0xFFD97757)
    "codex" -> "" to Color(0xFF4B4F58)
    "gemini", "antigravity" -> "" to Color(0xFF4F7FE8)
    "opencode" -> "oc" to Color(0xFF565E6B)
    "amp" -> "A" to Color(0xFFD9484D)
    "pi" -> "π" to Color(0xFF6D5BD0)
    "cursor-agent", "cursor" -> "▲" to Color(0xFF41464F)
    "copilot", "github-copilot" -> "◉" to Color(0xFF7447C9)
    null, "" -> "" to Color(0xFF3E4A5A)
    else -> app.take(1).uppercase() to Color(0xFF4E5D94)
}

/** The marks that are drawn: Claude's burst, Codex's rings, Gemini's star, a shell's prompt. */
@Composable
private fun Mark(app: String?, size: Dp) = Canvas(Modifier.size(size)) {
    val s = this.size.minDimension
    val c = center
    val ink = Color.White
    when (app) {
        "claude-code", "claude" -> for (i in 0 until 10) {
            val a = i * PI / 5
            // Its rays aren't all the same length.
            val r = s * if (i % 2 == 0) 0.47f else 0.4f
            drawLine(ink, c + Offset(cos(a).toFloat(), sin(a).toFloat()) * (s * 0.07f), c + Offset(cos(a).toFloat(), sin(a).toFloat()) * r, s * 0.105f, StrokeCap.Round)
        }
        "codex" -> {
            for (i in 0 until 6) {
                val a = i * PI / 3
                drawCircle(ink, s * 0.17f, c + Offset(cos(a).toFloat(), sin(a).toFloat()) * (s * 0.25f), style = Stroke(s * 0.075f))
            }
        }
        "gemini", "antigravity" -> drawPath(
            Path().apply {
                moveTo(c.x, 0f)
                quadraticTo(c.x + s * 0.08f, c.y - s * 0.08f, s, c.y)
                quadraticTo(c.x + s * 0.08f, c.y + s * 0.08f, c.x, s)
                quadraticTo(c.x - s * 0.08f, c.y + s * 0.08f, 0f, c.y)
                quadraticTo(c.x - s * 0.08f, c.y - s * 0.08f, c.x, 0f)
            },
            ink,
        )
        else -> {
            drawPath(Path().apply { moveTo(s * 0.12f, s * 0.24f); lineTo(s * 0.4f, s * 0.5f); lineTo(s * 0.12f, s * 0.76f) }, ink, style = Stroke(s * 0.12f, cap = StrokeCap.Round, join = StrokeJoin.Round))
            drawLine(ink, Offset(s * 0.54f, s * 0.78f), Offset(s * 0.9f, s * 0.78f), s * 0.12f, StrokeCap.Round)
        }
    }
}

/** A rounded square for what runs in a session, with its state on its corner. */
@Composable
fun AppBadge(app: String?, size: Dp = 42.dp, status: String? = null, on: Color = tones.card) {
    val (letters, tile) = mark(app)
    Box(Modifier.size(size)) {
        Box(
            Modifier.size(size).background(Brush.linearGradient(listOf(Color.White.copy(alpha = 0.12f).compositeOver(tile), tile)), RoundedCornerShape(size * 0.3f)),
            contentAlignment = Alignment.Center,
        ) {
            if (letters.isEmpty()) Mark(app, size * 0.56f) else Text(
                letters, color = Color.White, fontWeight = FontWeight.Bold, fontFamily = if (app == null) Mono else Sans,
                fontSize = (size.value * if (letters.length > 1) 0.36f else 0.46f).sp, lineHeight = (size.value * 0.6f).sp,
            )
        }
        if (status != null && status != "idle") {
            Box(Modifier.align(Alignment.BottomEnd).offset(3.dp, 3.dp).size(14.dp).background(on, CircleShape), contentAlignment = Alignment.Center) { StatusDot(status) }
        }
    }
}

/** A space's first letter on its own colour, the one it has on the computer. */
@Composable
fun SpaceAvatar(name: String, color: Color, size: Dp = 30.dp) {
    Box(Modifier.size(size).background(color.copy(alpha = 0.2f), RoundedCornerShape(size * 0.3f)), contentAlignment = Alignment.Center) {
        Text(name.take(1).uppercase().ifEmpty { "·" }, color = color, fontWeight = FontWeight.Bold, fontSize = (size.value * 0.5f).sp, lineHeight = (size.value * 0.6f).sp)
    }
}

/** Zendr's dragon. */
@Composable
fun ZendrLogo(size: Dp, modifier: Modifier = Modifier) {
    Image(painterResource(R.drawable.zendr_logo), null, modifier.size(size))
}

/** An icon on a soft square of its colour. */
@Composable
fun IconTile(icon: ImageVector, color: Color = tones.accent, size: Dp = 36.dp) {
    Box(Modifier.size(size).background(color.copy(alpha = 0.16f), RoundedCornerShape(size * 0.3f)), contentAlignment = Alignment.Center) {
        Icon(icon, null, tint = color, modifier = Modifier.size(size * 0.53f))
    }
}

/** The bar at the top of a place: its name, what it's about, and what you can do. */
@Composable
fun Bar(title: String, sub: (@Composable () -> Unit)? = null, onBack: (() -> Unit)? = null, actions: @Composable RowScope.() -> Unit = {}) {
    Row(
        Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.statusBars).heightIn(min = 60.dp).padding(start = if (onBack != null) 4.dp else 18.dp, end = 6.dp, top = 6.dp, bottom = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (onBack != null) IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back", tint = tones.text) }
        Column(Modifier.weight(1f).padding(horizontal = if (onBack != null) 4.dp else 0.dp)) {
            Text(
                title, fontSize = if (onBack != null) 19.sp else 25.sp, lineHeight = if (onBack != null) 24.sp else 31.sp, fontWeight = FontWeight.Bold,
                maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() },
            )
            sub?.invoke()
        }
        actions()
    }
}

/** A few choices in a line; what's picked slides to it. */
@Composable
fun Segments(choices: List<Pair<String, String>>, value: String, modifier: Modifier = Modifier, color: Color = tones.fill, ink: Color = tones.onFill, onPick: (String) -> Unit) {
    val at = choices.indexOfFirst { it.first == value }.coerceAtLeast(0)
    BoxWithConstraints(modifier.fillMaxWidth().height(44.dp).clip(CONTROL).background(tones.raised).padding(3.dp)) {
        val w = maxWidth / choices.size
        val x by animateDpAsState(w * at, spring(0.8f, 480f), label = "segment")
        val bg by animateColorAsState(color, label = "segment colour")
        Box(Modifier.offset(x).width(w).fillMaxHeight().background(bg, RoundedCornerShape(9.5.dp)))
        Row {
            for ((key, label) in choices) {
                val on = key == value
                val c by animateColorAsState(if (on) ink else tones.muted, label = "segment text")
                Box(
                    Modifier.weight(1f).fillMaxHeight().clip(RoundedCornerShape(9.5.dp)).clickable { onPick(key) }.semantics { role = Role.RadioButton; selected = on },
                    contentAlignment = Alignment.Center,
                ) { Text(label, color = c, fontSize = 14.sp, fontWeight = if (on) FontWeight.SemiBold else FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis) }
            }
        }
    }
}

/** A line of the settings: what it is, what it does, and its control at the end. */
@Composable
fun SettingRow(
    title: String, detail: String? = null, icon: ImageVector? = null, color: Color = tones.accent,
    onClick: (() -> Unit)? = null, end: @Composable () -> Unit = { if (onClick != null) Chevron() },
) {
    Row(
        (if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier).fillMaxWidth().heightIn(min = 58.dp).padding(horizontal = 14.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) {
            IconTile(icon, color)
            Spacer(Modifier.width(13.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(title, fontSize = 15.5.sp, fontWeight = FontWeight.Medium)
            if (detail != null) Text(detail, fontSize = 13.sp, lineHeight = 18.sp, color = tones.muted)
        }
        Spacer(Modifier.width(10.dp))
        end()
    }
}

/** A setting that's on or off; the whole line is its switch. */
@Composable
fun ToggleRow(title: String, detail: String? = null, icon: ImageVector? = null, color: Color = tones.accent, on: Boolean, enabled: Boolean = true, onChange: (Boolean) -> Unit) {
    Row(
        Modifier.fillMaxWidth().toggleable(on, enabled = enabled, role = Role.Switch, onValueChange = onChange).heightIn(min = 58.dp).padding(horizontal = 14.dp, vertical = 9.dp).alpha(if (enabled) 1f else 0.5f),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icon != null) {
            IconTile(icon, color)
            Spacer(Modifier.width(13.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(title, fontSize = 15.5.sp, fontWeight = FontWeight.Medium)
            if (detail != null) Text(detail, fontSize = 13.sp, lineHeight = 18.sp, color = tones.muted)
        }
        Spacer(Modifier.width(12.dp))
        Switch(
            checked = on, onCheckedChange = null, enabled = enabled,
            colors = SwitchDefaults.colors(
                checkedTrackColor = tones.fill, checkedThumbColor = tones.onFill, uncheckedTrackColor = tones.raised, uncheckedThumbColor = tones.muted, uncheckedBorderColor = tones.line,
            ),
        )
    }
}

@Composable
fun Chevron() = Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, tint = tones.dim, modifier = Modifier.size(20.dp))

/** A hair between lines, from where their words start. */
@Composable
fun Line(start: Dp = 63.dp) = Box(Modifier.fillMaxWidth().padding(start = start).height(1.dp).background(tones.line.copy(alpha = 0.7f)))

/** The computer app's turning mark, for something under way. */
@Composable
fun Turner(color: Color = tones.accent, size: Dp = 18.dp) {
    val at = turning(720)
    Box(Modifier.size(size + 2.dp), contentAlignment = Alignment.Center) {
        Text(TURNS[(at * TURNS.length).toInt() % TURNS.length].toString(), color = color, fontFamily = Mono, fontSize = size.value.sp, lineHeight = size.value.sp)
    }
}

/** A bone: where something is going to be, with a light passing over it. */
@Composable
fun Bone(modifier: Modifier = Modifier, shape: Shape = RoundedCornerShape(7.dp)) {
    val at = turning(1300, "bone")
    val t = tones
    val shine = t.text.copy(alpha = if (t.dark) 0.09f else 0.06f).compositeOver(t.raised)
    BoxWithConstraints(modifier.clip(shape).background(t.raised)) {
        val w = constraints.maxWidth.toFloat().coerceAtLeast(1f)
        val x = -w + at * 3 * w
        Box(Modifier.fillMaxWidth().fillMaxHeight().background(Brush.linearGradient(listOf(t.raised, shine, t.raised), start = Offset(x, 0f), end = Offset(x + w, w * 0.2f))))
    }
}

/** Nothing here yet: a drawing, what that means, and what to do. */
@Composable
fun Empty(title: String, text: String, modifier: Modifier = Modifier, art: @Composable () -> Unit, action: @Composable ColumnScope.() -> Unit = {}) {
    Column(modifier.fillMaxWidth().padding(horizontal = 30.dp, vertical = 28.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        art()
        Spacer(Modifier.height(18.dp))
        Text(title, fontSize = 20.sp, lineHeight = 26.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
        Spacer(Modifier.height(7.dp))
        Text(text, fontSize = 15.sp, lineHeight = 21.sp, color = tones.muted, textAlign = TextAlign.Center)
        action()
    }
}

/** A count on its colour. */
@Composable
fun Count(n: Int, color: Color = tones.blocked) {
    Box(Modifier.heightIn(min = 20.dp).background(color.copy(alpha = 0.18f), CircleShape).padding(horizontal = 7.dp, vertical = 2.dp), contentAlignment = Alignment.Center) {
        Text(if (n > 99) "99+" else "$n", color = color, fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Bold)
    }
}

/** A quiet notice in its colour. */
@Composable
fun Notice(text: String, color: Color = tones.blocked, action: String? = null, onClick: (() -> Unit)? = null) {
    Row(
        (if (onClick != null) Modifier.press(CONTROL, onClick = onClick) else Modifier.clip(CONTROL)).fillMaxWidth().background(color.copy(alpha = 0.13f)).padding(horizontal = 14.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(text, color = color, fontSize = 14.sp, lineHeight = 19.sp, modifier = Modifier.weight(1f))
        if (action != null) Text(action, color = color, fontSize = 14.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(start = 12.dp))
    }
}

@Composable
fun IconAction(icon: ImageVector, label: String, color: Color = tones.text, onClick: () -> Unit) {
    IconButton(onClick = onClick, modifier = Modifier.semantics { contentDescription = label }) { Icon(icon, null, tint = color, modifier = Modifier.size(22.dp)) }
}
