package dev.zendr.companion

import androidx.compose.ui.draw.rotate
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.getValue
import androidx.compose.animation.AnimatedVisibility
import android.text.format.DateUtils
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch

/** About Zendr: the version, updates, who made it and what it's made from. */
@Composable
fun AboutScreen(store: Store, onBack: () -> Unit) {
    val t = tones
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val uri = LocalUriHandler.current
    val installed = remember { Updates.installed(context) }
    fun open(url: String) = runCatching { uri.openUri(url) }

    Column(Modifier.fillMaxSize()) {
        Bar("About", onBack = onBack)
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 14.dp).navigationBarsPadding().padding(bottom = 24.dp)) {
            // The dragon puts itself together each time.
            Column(Modifier.fillMaxWidth().padding(top = 6.dp, bottom = 16.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Box(
                    Modifier.size(168.dp).background(Brush.radialGradient(listOf(t.fill.copy(alpha = 0.26f), t.fill.copy(alpha = 0f))), CircleShape),
                    contentAlignment = Alignment.Center,
                ) { PixelDragon(108.dp, (seconds(1.2f) / 0.95f).coerceIn(0f, 1f)) }
                Text("Zendr", fontSize = 30.sp, lineHeight = 36.sp, fontWeight = FontWeight.Bold)
                Text("Version $installed", fontSize = 14.sp, color = t.muted)
                Spacer(Modifier.height(10.dp))
                Text(
                    "Your terminals and coding agents, in your pocket.",
                    textAlign = TextAlign.Center, fontSize = 15.sp, lineHeight = 21.sp, color = t.muted, modifier = Modifier.padding(horizontal = 20.dp),
                )
            }

            Card { UpdatesRow(store) }

            Title("The project")
            Card {
                LinkRow("Source code", "github.com/ruchira-edirisinghe/zendr", Glyphs.Code) { open(Updates.REPO) }
                Line()
                LinkRow("All releases", "For Windows, Mac and Android", Glyphs.Download) { open("${Updates.REPO}/releases") }
                Line()
                LinkRow("Using the phone app", "Pairing, alerts and the terminal", Glyphs.Book) { open("${Updates.REPO}#zendr-on-your-phone") }
                Line()
                LinkRow("Report a problem", "Open an issue on GitHub", Glyphs.Alert) { open("${Updates.REPO}/issues/new") }
            }
            Credits()

            Text(
                "Your terminals go only between this phone and your computers, encrypted end to end. When the two can't talk directly, a public iroh relay passes the encrypted traffic on. The app asks GitHub for new versions, nothing else.",
                fontSize = 13.sp, lineHeight = 18.sp, textAlign = TextAlign.Center, color = t.dim, modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 18.dp),
            )
        }
    }
}

@Composable
private fun LinkRow(title: String, detail: String, icon: androidx.compose.ui.graphics.vector.ImageVector, onClick: () -> Unit) =
    SettingRow(title, detail, icon, onClick = onClick) { Icon(Glyphs.Open, null, tint = tones.dim, modifier = Modifier.size(17.dp)) }

/** Whether there's a newer version, and the way to look or to get it. */
@Composable
fun UpdatesRow(store: Store) {
    val t = tones
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val installed = remember { Updates.installed(context) }
    val latest = Updates.latest
    val out = latest != null && Updates.newer(latest.version, installed)
    SettingRow(
        if (out) "Zendr ${latest!!.version} is out" else "Updates",
        when {
            Updates.checking -> "Looking for a new version…"
            Updates.error != null -> Updates.error!!
            out -> "Tap to see what's new and get it."
            latest != null -> "You have the newest version."
            store.updateCheckedAt > 0 -> if (System.currentTimeMillis() - store.updateCheckedAt < 60_000) "Checked just now." else "Checked: " + DateUtils.getRelativeTimeSpanString(store.updateCheckedAt) + "."
            else -> "Zendr looks for new versions by itself."
        },
        Glyphs.Download, if (Updates.error != null) t.blocked else t.accent, onClick = if (out) ({ Updates.offer = latest }) else null,
    ) {
        if (Updates.checking) Turner()
        else if (out) Chevron()
        else QuietButton("Check", compact = true) { scope.launch { Updates.check(context, store, manual = true) } }
    }
}

/** Who wrote the add-ons Zendr offers (config/addons on the computer, each with its NOTICE). */
private val ADDON_AUTHORS = listOf(
    "adamentwistle", "Aryan1092raj", "chappse6", "CMehlstaeubler", "CodeyPacker", "cunderw",
    "cybertron288", "dmazlum", "DnzzL", "doominkim", "felixfisher", "GaganSD",
    "Ghamza-Jd", "greenflagged", "herunan", "iml885203", "imutaroh", "jkuepker",
    "jlopezlira", "mrolafsson", "mustafaTokmak", "napalmpapalam", "nozikov", "ozcberkay",
    "ReyArlena", "ryanthedev", "shihyuho", "thebends2k", "thomasschafer", "thuanlm215",
)

/** Everyone and everything Zendr is made by and from. */
@Composable
fun Credits() {
    val t = tones
    val uri = LocalUriHandler.current
    var everyone by remember { mutableStateOf(false) }
    fun open(url: String) = runCatching { uri.openUri(url) }

    Title("Made by")
    Card {
        LinkRow("Ruchira Edirisinghe", "Created Zendr. ruchiraedirisinghe.com", Glyphs.Heart) { open("https://ruchiraedirisinghe.com") }
        Line()
        LinkRow("Iddhi Sulakshana", "claude-mods, with the session bridge, and the Telegram MCP. github.com/iddhi-sulakshana", Glyphs.People) { open("https://github.com/iddhi-sulakshana") }
        Line()
        LinkRow("Leo Felcianas", "key-vault-for-llm: agents use your keys without seeing them. github.com/DFanso", Glyphs.Key) { open("https://github.com/DFanso") }
    }

    Title("Made from")
    Card {
        LinkRow("Herdr", "The app Zendr is built on, by the Herdr authors. herdr.dev", Glyphs.Terminals) { open("https://herdr.dev") }
        Line()
        LinkRow("Herdr's source", "herdr-app, herdr-core and herdr. github.com/herdrdev", Glyphs.Code) { open("https://github.com/herdrdev") }
        Line()
        LinkRow("cmux", "By Manaflow. Ideas for the inbox, the rings and the sidebar. cmux.com", Glyphs.Ideas) { open("https://cmux.com") }
        Line()
        LinkRow("Warp", "Ideas for the command suggestions. warp.dev", Glyphs.Ideas) { open("https://www.warp.dev") }
        Line()
        SettingRow("The Herdr community", "${ADDON_AUTHORS.size} people made the 48 add-ons in Zendr's settings on the computer.", Glyphs.Addons, onClick = { everyone = !everyone }) {
            Icon(Glyphs.Down, if (everyone) "Hide them" else "Show them", tint = t.dim, modifier = Modifier.size(19.dp).rotate(if (everyone) 180f else 0f))
        }
        AnimatedVisibility(everyone) {
            Text(ADDON_AUTHORS.joinToString(", "), fontSize = 13.5.sp, lineHeight = 20.sp, color = t.muted, modifier = Modifier.padding(start = 63.dp, end = 16.dp, bottom = 14.dp))
        }
    }

    Title("In this app")
    Card {
        LinkRow("Lucide", "Every icon. ISC licence. lucide.dev", Glyphs.Drawn) { open("https://lucide.dev") }
        Line()
        LinkRow("Composables Icons", "Lucide for Android. composables.com", Glyphs.Drawn) { open("https://composables.com/icons") }
        Line()
        LinkRow("iroh", "By n0. How the phone and the computer meet. Apache 2.0 or MIT. iroh.computer", Glyphs.Hub) { open("https://www.iroh.computer") }
        Line()
        LinkRow("ZXing Android Embedded", "By JourneyApps. Scans the pairing code. Apache 2.0", Glyphs.Scan) { open("https://github.com/journeyapps/zxing-android-embedded") }
        Line()
        LinkRow("Google Sans and JetBrains Mono", "The two fonts. SIL Open Font License", Glyphs.Font) { open("https://openfontlicense.org") }
        Line()
        LinkRow("Jetpack Compose and Kotlin", "By Google and JetBrains. Apache 2.0", Glyphs.Phone) { open("https://developer.android.com/compose") }
        Line()
        LinkRow("Licence", "Zendr is free and open source, under Apache 2.0.", Glyphs.Licence) { open("${Updates.REPO}/blob/main/LICENSE") }
        Line()
        LinkRow("Notices", "What each part is, and its terms.", Glyphs.Notices) { open("${Updates.REPO}/blob/main/NOTICE") }
    }
    Text(
        "Zendr is a separate build. It isn't made or endorsed by the Herdr authors, Manaflow or Warp.",
        fontSize = 13.sp, lineHeight = 18.sp, textAlign = TextAlign.Center, color = t.dim, modifier = Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 14.dp),
    )
}
