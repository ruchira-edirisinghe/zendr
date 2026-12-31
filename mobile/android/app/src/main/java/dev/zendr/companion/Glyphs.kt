package dev.zendr.companion

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.unit.dp

/** Line icons the core icon set doesn't have, drawn on a 24-unit grid (tinted like any icon). */
object Glyphs {
    private fun line(name: String, vararg paths: String): ImageVector {
        val b = ImageVector.Builder(name, 24.dp, 24.dp, 24f, 24f)
        for (d in paths) {
            b.addPath(
                addPathNodes(d), stroke = SolidColor(Color.Black), strokeLineWidth = 2f,
                strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round,
            )
        }
        return b.build()
    }

    val Sun by lazy {
        line(
            "sun", "M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8z",
            "M12 2v2", "M12 20v2", "M4.93 4.93l1.41 1.41", "M17.66 17.66l1.41 1.41",
            "M2 12h2", "M20 12h2", "M6.34 17.66l-1.41 1.41", "M19.07 4.93l-1.41 1.41",
        )
    }
    val Moon by lazy { line("moon", "M12 3a6 6 0 0 0 9 9a9 9 0 1 1-9-9z") }
    val Download by lazy { line("download", "M12 3v12", "M7 10l5 5l5-5", "M5 21h14") }
    val Code by lazy { line("code", "M16 18l6-6l-6-6", "M8 6l-6 6l6 6") }
    val Book by lazy {
        line("book", "M4 19.5A2.5 2.5 0 0 1 6.5 17H20", "M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z")
    }
    val Alert by lazy { line("alert", "M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20z", "M12 8v4", "M12 16h.01") }
    val Licence by lazy {
        line("licence", "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z", "M14 2v6h6", "M16 13H8", "M16 17H8")
    }
    val Heart by lazy {
        line("heart", "M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2c-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7z")
    }
    val Unlink by lazy {
        line(
            "unlink", "M18.84 12.25l1.72-1.71a5 5 0 0 0-7.07-7.07l-1.72 1.71", "M5.17 11.75l-1.71 1.71a5 5 0 0 0 7.07 7.07l1.71-1.71",
            "M8 2v3", "M2 8h3", "M16 22v-3", "M22 16h-3",
        )
    }
    val Up by lazy { line("up", "M12 19V5", "M5 12l7-7l7 7") }
    val Bang by lazy { line("bang", "M12 6v8", "M12 18h.01") }
    val Cross by lazy { line("cross", "M6 6l12 12", "M18 6L6 18") }
    val Open by lazy { line("open", "M15 3h6v6", "M10 14L21 3", "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6") }
    // The bar at the bottom, and the settings.
    val Terminals by lazy { line("terminals", "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "M7 9l3 3l-3 3", "M13 15h4") }
    val Hub by lazy { line("hub", "M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z", "M12 9V4", "M9.5 13.6L5 17", "M14.5 13.6L19 17", "M12 2.2v.01", "M3.6 18v.01", "M20.4 18v.01") }
    val Bell by lazy { line("bell", "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9", "M10.3 21a2 2 0 0 0 3.4 0") }
    val Sliders by lazy { line("sliders", "M4 6h8", "M18 6h2", "M15 3.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z", "M4 12h2", "M12 12h8", "M9 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z", "M4 18h8", "M18 18h2", "M15 15.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z") }
    val Plus by lazy { line("plus", "M12 5v14", "M5 12h14") }
    val Search by lazy { line("search", "M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14z", "M20 20l-4-4") }
    val Laptop by lazy { line("laptop", "M6 5h12a1.5 1.5 0 0 1 1.5 1.5V15h-15V6.5A1.5 1.5 0 0 1 6 5z", "M2.5 19h19") }
    val Down by lazy { line("down", "M6 9l6 6l6-6") }
    val Clock by lazy { line("clock", "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z", "M12 7v5l3 2") }
    val Stack by lazy { line("stack", "M4 6h12", "M4 12h12", "M4 18h7", "M19 13v6", "M16 16h6") }
    val Lock by lazy { line("lock", "M6 11h12a1.5 1.5 0 0 1 1.5 1.5V19a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19v-6.5A1.5 1.5 0 0 1 6 11z", "M8 11V7.5a4 4 0 0 1 8 0V11") }
    val Wave by lazy { line("wave", "M4 10v4", "M8 7v10", "M12 4v16", "M16 8v8", "M20 10.5v3") }
    val Hand by lazy { line("hand", "M8 4h8a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "M2.5 9v6", "M21.5 9v6") }
    val Wrap by lazy { line("wrap", "M4 6h16", "M4 12h13a3 3 0 0 1 0 6h-4", "M15.5 15.5L13 18l2.5 2.5", "M4 18h4") }
    val Look by lazy { line("look", "M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.8 1.8-1.7c0-1.3-1-1.6-1-2.6c0-.9.7-1.5 1.7-1.5H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3z", "M7.5 11v.01", "M10.5 7.5v.01", "M15 7.8v.01") }
    val Zzz by lazy { line("quiet", "M4 5h7l-7 8h7", "M14 11h6l-6 7h6") }
    val Scan by lazy { line("scan", "M4 8V6a2 2 0 0 1 2-2h2", "M16 4h2a2 2 0 0 1 2 2v2", "M20 16v2a2 2 0 0 1-2 2h-2", "M8 20H6a2 2 0 0 1-2-2v-2", "M4 12h16") }
    val Chat by lazy { line("chat", "M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z") }
    val Info by lazy { line("info", "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z", "M12 11v5", "M12 8h.01") }
    val Tick by lazy { line("tick", "M5 12.5l4.5 4.5L19 7.5") }
    val Trash by lazy { line("trash", "M4 7h16", "M9 7V4.5h6V7", "M6 7l1 13h10l1-13") }
    val Gear by lazy { line("gear", "M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z", "M12 3v3", "M12 18v3", "M3 12h3", "M18 12h3", "M5.6 5.6l2.1 2.1", "M16.3 16.3l2.1 2.1", "M5.6 18.4l2.1-2.1", "M16.3 7.7l2.1-2.1") }
    val Eye by lazy { line("eye", "M2.5 12S6 5.5 12 5.5S21.5 12 21.5 12S18 18.5 12 18.5S2.5 12 2.5 12z", "M12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z") }
    val Text by lazy { line("text", "M4 18L9 6l5 12", "M5.7 14h6.6", "M15.5 18l3-7l3 7", "M16.5 15.8h4") }
    val Keys by lazy { line("keys", "M4 6h16a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 20 18H4a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 4 6z", "M6.5 10h.01", "M10.2 10h.01", "M13.8 10h.01", "M17.5 10h.01", "M8 14h8") }
    val Enter by lazy { line("enter", "M20 5v7a2 2 0 0 1-2 2H5", "M9 10l-4 4l4 4") }
}
