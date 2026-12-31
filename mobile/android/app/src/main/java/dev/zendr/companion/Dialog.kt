package dev.zendr.companion

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.DialogProperties

/** A box over the app: what it's about, and at its foot one thing to do and the way out. */
@Composable
fun Dialog(
    title: String, onClose: () -> Unit, sure: String? = null, enabled: Boolean = true, danger: Boolean = false, close: String = "Cancel", onSure: () -> Unit = {},
    art: (@Composable () -> Unit)? = null, more: (@Composable () -> Unit)? = null, content: @Composable ColumnScope.() -> Unit,
) {
    val t = tones
    androidx.compose.ui.window.Dialog(onClose, DialogProperties(usePlatformDefaultWidth = false)) {
        Column(Modifier.padding(horizontal = 22.dp, vertical = 30.dp).widthIn(max = 440.dp).fillMaxWidth().background(t.card, RoundedCornerShape(24.dp)).padding(20.dp)) {
            Column(Modifier.weight(1f, fill = false).heightIn(max = 520.dp).verticalScroll(rememberScrollState())) {
                art?.let {
                    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) { it() }
                    Spacer(Modifier.height(14.dp))
                }
                Text(
                    title, fontSize = 20.sp, lineHeight = 26.sp, fontWeight = FontWeight.Bold, color = t.text, textAlign = if (art != null) TextAlign.Center else TextAlign.Start,
                    modifier = Modifier.fillMaxWidth().semantics { heading() },
                )
                Spacer(Modifier.height(10.dp))
                content()
            }
            Spacer(Modifier.height(20.dp))
            more?.let { it(); Spacer(Modifier.height(10.dp)) }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                if (sure == null) PrimaryButton(close, Modifier.weight(1f), onClick = onClose) else {
                    QuietButton(close, Modifier.weight(1f).heightIn(min = 50.dp), onClick = onClose)
                    if (danger) DangerButton(sure, Modifier.weight(1f), onSure) else PrimaryButton(sure, Modifier.weight(1f), enabled, onClick = onSure)
                }
            }
        }
    }
}

@Composable
private fun DangerButton(text: String, modifier: Modifier, onClick: () -> Unit) {
    val c = tones.blocked
    Row(
        modifier.heightIn(min = 50.dp).press(RoundedCornerShape(14.dp), onClick = onClick).background(c).padding(horizontal = 18.dp, vertical = 13.dp),
        horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically,
    ) { Text(text, color = if (tones.dark) Color(0xFF1B0605) else Color.White, fontSize = 16.sp, fontWeight = FontWeight.SemiBold) }
}
