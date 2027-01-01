package dev.zendr.companion

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import kotlinx.coroutines.launch

/** Adds a computer: scan its code, or paste its link. */
@Composable
fun PairScreen(store: Store, link: String?, onDone: (Computer?) -> Unit) {
    val t = tones
    val scope = rememberCoroutineScope()
    var text by remember { mutableStateOf(link.orEmpty()) }
    var typing by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    // Couldn't reach the computer: what to check pops up.
    var help by remember { mutableStateOf<Computer?>(null) }

    fun pair(raw: String) {
        val c = Computer.fromLink(raw)
        if (c == null) {
            error = "That isn't a Zendr pairing code. It starts with zendr://pair"
            return
        }
        busy = c.name
        error = null
        scope.launch {
            try {
                val hello = Api.hello(null, c)
                onDone(store.add(c.copy(name = hello.optString("name").ifEmpty { c.name })))
            } catch (e: Exception) {
                error = e.message
                if (e.problem() == Problem.Offline) help = c
            } finally {
                busy = null
            }
        }
    }

    val scan = rememberLauncherForActivityResult(ScanContract()) { r -> r.contents?.let { text = it; pair(it) } }
    LaunchedEffect(link) { if (!link.isNullOrEmpty()) { text = link; pair(link) } }

    Column(Modifier.fillMaxSize()) {
        Bar("Add a computer", onBack = { onDone(null) })
        Column(
            Modifier.weight(1f).imePadding().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).navigationBarsPadding().padding(bottom = 20.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            LinkArt(Modifier.padding(vertical = 14.dp), 290.dp)
            Card {
                Way(1, "On the computer, open Zendr, then Settings, then Phone, and turn it on.")
                Line(58.dp)
                Way(2, "Scan the code it shows. The six letters beside it show here too once it's added.")
                Line(58.dp)
                Way(3, "That's all. It works from any Wi-Fi or mobile data, with no VPN and no account.")
            }
            Spacer(Modifier.height(20.dp))
            PrimaryButton(busy?.let { "Reaching $it…" } ?: "Scan the code", Modifier.fillMaxWidth(), busy = busy != null, icon = Glyphs.Scan) {
                scan.launch(ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE).setPrompt("Scan the code in Zendr, under Settings, Phone").setBeepEnabled(false).setOrientationLocked(false))
            }
            error?.let { Spacer(Modifier.height(12.dp)); Notice(it) }
            Spacer(Modifier.height(10.dp))
            if (!typing) QuietButton("Paste a link instead", Modifier.fillMaxWidth()) { typing = true }
            AnimatedVisibility(typing) {
                Column {
                    Text("On the computer, press Copy link under the code, and send it to this phone.", fontSize = 13.5.sp, lineHeight = 19.sp, color = t.muted, modifier = Modifier.padding(start = 4.dp, bottom = 9.dp, top = 4.dp))
                    Box(Modifier.fillMaxWidth().background(t.card, CONTROL).padding(14.dp).heightIn(min = 44.dp)) {
                        if (text.isEmpty()) Text("zendr://pair?…", color = t.dim, fontSize = 14.sp, fontFamily = Mono)
                        BasicTextField(
                            text, { text = it }, maxLines = 5, textStyle = TextStyle(color = t.text, fontSize = 14.sp, fontFamily = Mono), cursorBrush = SolidColor(t.accent),
                            modifier = Modifier.fillMaxWidth().semantics { contentDescription = "Pairing link" },
                        )
                    }
                    Spacer(Modifier.height(10.dp))
                    PrimaryButton("Add it", Modifier.fillMaxWidth(), enabled = text.isNotBlank() && busy == null) { pair(text) }
                }
            }
        }
    }

    help?.let { c -> ConnectionHelp(c.name, c.node != null, onRetry = { help = null; pair(text) }, onClose = { help = null }) }
}

@Composable
private fun Way(n: Int, text: String) {
    Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(30.dp).background(tones.fill.copy(alpha = 0.2f), CircleShape), contentAlignment = Alignment.Center) {
            Text("$n", color = tones.accent, fontWeight = FontWeight.Bold, fontSize = 14.sp)
        }
        Spacer(Modifier.width(14.dp))
        Text(text, fontSize = 15.sp, lineHeight = 21.sp)
    }
}
