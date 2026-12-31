package dev.zendr.companion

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

            Card {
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

            Title("Made by")
            Card {
                LinkRow("Ruchira Edirisinghe", "Made Zendr. ruchiraedirisinghe.com", Glyphs.Heart) { open("https://ruchiraedirisinghe.com") }
                Line()
                LinkRow("Iddhi Sulakshana", "The Claude mods and KV. github.com/iddhi-sulakshana", Glyphs.Heart) { open("https://github.com/iddhi-sulakshana") }
                Line()
                LinkRow("Leo Felcianas", "The Claude mods and KV. github.com/DFanso", Glyphs.Heart) { open("https://github.com/DFanso") }
            }

            Title("Made from")
            Card {
                LinkRow("Herdr", "The app Zendr is built on. herdr.dev", Glyphs.Terminals) { open("https://herdr.dev") }
                Line()
                LinkRow("cmux", "By Manaflow, for ideas. cmux.com", Glyphs.Terminals) { open("https://cmux.com") }
                Line()
                LinkRow("iroh", "How the phone and the computer meet. iroh.computer", Glyphs.Hub) { open("https://www.iroh.computer") }
            }

            Title("The project")
            Card {
                LinkRow("Source code", "github.com/ruchira-edirisinghe/zendr", Glyphs.Code) { open(Updates.REPO) }
                Line()
                LinkRow("All releases", "For Windows, Mac and Android", Glyphs.Download) { open("${Updates.REPO}/releases") }
                Line()
                LinkRow("Using the phone app", "Pairing, alerts and the terminal", Glyphs.Book) { open("${Updates.REPO}#zendr-on-your-phone") }
                Line()
                LinkRow("Report a problem", "Open an issue on GitHub", Glyphs.Alert) { open("${Updates.REPO}/issues/new") }
                Line()
                LinkRow("Licence", "Apache 2.0, free and open source. The fonts are under the OFL.", Glyphs.Licence) { open("${Updates.REPO}/blob/main/LICENSE") }
            }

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
