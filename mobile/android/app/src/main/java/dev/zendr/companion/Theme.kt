package dev.zendr.companion

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import org.json.JSONObject

/** The colours everything is drawn with: the same names, and the same calm greys, as Zendr on the computer. */
@Immutable
data class Tones(
    val dark: Boolean,
    /** Behind everything. */
    val canvas: Color,
    /** Cards and bars. */
    val card: Color,
    /** On a card: fields, tiles, keys. */
    val raised: Color,
    val line: Color,
    val text: Color,
    val muted: Color,
    val dim: Color,
    /** Links and what's picked. */
    val accent: Color,
    /** A filled button, and what's written on it. */
    val fill: Color,
    val onFill: Color,
    val working: Color,
    val blocked: Color,
    val done: Color,
    /** The six a space or an agent can have (ansi1 to ansi6 on the computer). */
    val hues: List<Color>,
) {
    fun status(status: String?): Color = when (status) {
        "blocked" -> blocked
        "working" -> working
        "done" -> done
        else -> dim
    }

    /** A colour as the computer names it: "ansi4", or "#rrggbb". Without one, one of its own by [name]. */
    fun hue(color: String?, name: String): Color {
        color?.removePrefix("ansi")?.toIntOrNull()?.let { n -> hues.getOrNull((n - 1) % 8)?.let { return it } }
        return Palette.parseHex(color) ?: hues[(name.hashCode() and 0x7fffffff) % hues.size]
    }

    companion object {
        val Dark = Tones(
            dark = true,
            canvas = Color(0xFF1B1B1D), card = Color(0xFF28282B), raised = Color(0xFF353539), line = Color(0xFF3B3B40),
            text = Color(0xFFF2F2F4), muted = Color(0xFFABABB3), dim = Color(0xFF85858E),
            accent = Color(0xFF5AA9FF), fill = Color(0xFF0B74E5), onFill = Color.White,
            working = Color(0xFFFFB340), blocked = Color(0xFFFF7A70), done = Color(0xFF45CE7C),
            hues = listOf(0xFFFF7A70, 0xFF45CE7C, 0xFFFFB340, 0xFF5AA9FF, 0xFFC792F5, 0xFF45C8D6).map { Color(it) },
        )
        val Light = Tones(
            dark = false,
            canvas = Color(0xFFF2F2F6), card = Color(0xFFFFFFFF), raised = Color(0xFFEBEBF0), line = Color(0xFFDDDDE4),
            text = Color(0xFF1C1C1F), muted = Color(0xFF5E5E67), dim = Color(0xFF74747D),
            accent = Color(0xFF0A62C9), fill = Color(0xFF0B6BD6), onFill = Color.White,
            working = Color(0xFF9A5B00), blocked = Color(0xFFC52B25), done = Color(0xFF157A3C),
            hues = listOf(0xFFC52B25, 0xFF157A3C, 0xFF9A5B00, 0xFF0A62C9, 0xFF8A3FC7, 0xFF0B7A87).map { Color(it) },
        )

        /** The computer's own theme (`theme` in what /api/desk answers), or null when it isn't whole. */
        fun of(theme: JSONObject?): Tones? {
            val j = theme?.optJSONObject("colors") ?: return null
            fun at(name: String): Color? = argb(j.optString(name))
            val canvas = at("chrome") ?: return null
            val text = at("foreground") ?: return null
            // Some of them are see-through there: laid over what they sit on.
            fun solid(name: String, over: Color) = at(name)?.compositeOver(over)
            val dark = canvas.luminance() < 0.5f
            val base = if (dark) Dark else Light
            val card = (solid("popover", canvas) ?: base.card).let { if (near(it, canvas)) text.copy(alpha = 0.06f).compositeOver(canvas) else it }
            val raised = (solid("raised", card) ?: base.raised).let { if (near(it, card)) text.copy(alpha = 0.09f).compositeOver(card) else it }
            val accent = solid("accent", canvas) ?: base.accent
            return Tones(
                dark = dark, canvas = canvas, card = card, raised = raised,
                line = solid("border", card) ?: base.line, text = text,
                muted = solid("muted", card) ?: base.muted, dim = solid("dim", card) ?: base.dim,
                accent = accent, fill = accent, onFill = readable(at("accent_foreground"), accent),
                working = solid("working", canvas) ?: base.working, blocked = solid("blocked", canvas) ?: base.blocked, done = solid("done", canvas) ?: base.done,
                hues = (1..6).map { solid("ansi$it", canvas) ?: base.hues[it - 1] },
            )
        }

        private fun near(a: Color, b: Color) = contrast(a, b) < 1.04f

        /** [wanted] when it can be read on [on], else black or white, whichever can. */
        private fun readable(wanted: Color?, on: Color): Color =
            wanted?.takeIf { it.alpha > 0.9f && contrast(it, on) >= 4f } ?: if (contrast(Color.White, on) >= contrast(Color.Black, on)) Color.White else Color.Black

        fun contrast(a: Color, b: Color): Float {
            val x = a.luminance() + 0.05f
            val y = b.luminance() + 0.05f
            return maxOf(x, y) / minOf(x, y)
        }

        /** "#aarrggbb", as the computer sends them. */
        fun argb(s: String?): Color? {
            val h = s?.removePrefix("#")?.takeIf { it.length == 8 } ?: return null
            return h.toLongOrNull(16)?.let { Color(it) }
        }
    }
}

val LocalTones = staticCompositionLocalOf { Tones.Dark }

/** Short for what everything here draws with. */
val tones: Tones @Composable get() = LocalTones.current

/** How the app looks: like the phone, light, dark, or in the computer's own colours. */
object Appearance {
    val CHOICES = listOf("system" to "Phone", "light" to "Light", "dark" to "Dark", "computer" to "Computer")

    var theme by mutableStateOf("system")
        private set

    /** The computer's colours, as last seen: there at once the next time the app opens. */
    var computer by mutableStateOf<Tones?>(null)
        private set
    private var raw = ""

    fun load(store: Store) {
        theme = store.theme
        raw = store.computerTheme
        computer = runCatching { Tones.of(JSONObject(raw)) }.getOrNull()
    }

    fun set(store: Store, value: String) {
        theme = value
        store.theme = value
    }

    /** What the computer's theme is now. */
    fun learn(store: Store, theme: JSONObject?) {
        val now = theme?.toString() ?: return
        if (now == raw) return
        computer = Tones.of(theme) ?: return
        raw = now
        store.computerTheme = now
    }
}

/** The tones [theme] stands for right now. */
@Composable
fun tonesFor(theme: String = Appearance.theme): Tones {
    val like = if (isSystemInDarkTheme()) Tones.Dark else Tones.Light
    return when (theme) {
        "light" -> Tones.Light
        "dark" -> Tones.Dark
        "computer" -> Appearance.computer ?: like
        else -> like
    }
}

/** The letters the desktop app uses too. */
@OptIn(ExperimentalTextApi::class)
private fun variable(font: Int, vararg weights: Int) = FontFamily(
    weights.map { Font(font, FontWeight(it), variationSettings = FontVariation.Settings(FontVariation.weight(it))) },
)

val Sans = variable(R.font.google_sans, 400, 500, 600, 700)
val Mono = variable(R.font.jetbrains_mono, 400, 500, 700)

@Composable
fun ZendrTheme(theme: String = Appearance.theme, content: @Composable () -> Unit) {
    val to = tonesFor(theme)
    // A change of look fades over instead of jumping.
    val canvas by animateColorAsState(to.canvas, tween(320), label = "canvas")
    val card by animateColorAsState(to.card, tween(320), label = "card")
    val raised by animateColorAsState(to.raised, tween(320), label = "raised")
    val text by animateColorAsState(to.text, tween(320), label = "text")
    val t = to.copy(canvas = canvas, card = card, raised = raised, text = text)
    val container = t.fill.copy(alpha = if (t.dark) 0.24f else 0.13f).compositeOver(t.card)
    val scheme = (if (t.dark) darkColorScheme() else lightColorScheme()).copy(
        primary = t.accent, onPrimary = if (t.accent.luminance() > 0.3f) Color(0xFF08131F) else Color.White, primaryContainer = container, onPrimaryContainer = t.accent,
        secondary = t.accent, onSecondary = t.onFill, secondaryContainer = container, onSecondaryContainer = t.accent,
        tertiary = t.done, background = t.canvas, onBackground = t.text, surface = t.canvas, onSurface = t.text,
        surfaceVariant = t.raised, onSurfaceVariant = t.muted, surfaceTint = Color.Transparent,
        surfaceContainerLowest = t.canvas, surfaceContainerLow = t.card, surfaceContainer = t.card, surfaceContainerHigh = t.card, surfaceContainerHighest = t.raised,
        outline = t.dim, outlineVariant = t.line, error = t.blocked, onError = if (t.dark) Color.Black else Color.White,
        inverseSurface = t.text, inverseOnSurface = t.canvas, inversePrimary = t.accent,
    )
    CompositionLocalProvider(LocalTones provides t) {
        MaterialTheme(colorScheme = scheme, typography = remember { typography() }) {
            Surface(Modifier.fillMaxSize(), color = t.canvas, contentColor = t.text) { content() }
        }
    }
}

private fun typography(): Typography {
    fun TextStyle.sans() = copy(fontFamily = Sans)
    val b = Typography()
    return Typography(
        b.displayLarge.sans(), b.displayMedium.sans(), b.displaySmall.sans(), b.headlineLarge.sans(), b.headlineMedium.sans(), b.headlineSmall.sans(),
        b.titleLarge.sans(), b.titleMedium.sans(), b.titleSmall.sans(), b.bodyLarge.sans(), b.bodyMedium.sans(), b.bodySmall.sans(),
        b.labelLarge.sans(), b.labelMedium.sans(), b.labelSmall.sans(),
    )
}
