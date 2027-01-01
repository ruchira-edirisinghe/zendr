package dev.zendr.companion

import androidx.compose.ui.graphics.vector.ImageVector
import com.composables.icons.lucide.*

/**
 * Every icon in the app, by what it's for. They all come from Lucide (lucide.dev, ISC licence),
 * drawn as vectors: none is a character of a font, so they look the same on every phone.
 */
object Glyphs {
    // The places, and what they're about.
    val Terminals: ImageVector get() = Lucide.SquareTerminal
    val Prompt: ImageVector get() = Lucide.Terminal
    val Hub: ImageVector get() = Lucide.Network
    val Bell: ImageVector get() = Lucide.Bell
    val Sliders: ImageVector get() = Lucide.SlidersHorizontal
    val Gear: ImageVector get() = Lucide.Settings
    val Crown: ImageVector get() = Lucide.Crown
    val Chat: ImageVector get() = Lucide.MessageSquare
    val Talk: ImageVector get() = Lucide.MessagesSquare
    val Laptop: ImageVector get() = Lucide.Laptop
    val Phone: ImageVector get() = Lucide.Smartphone
    val People: ImageVector get() = Lucide.Users
    val Bot: ImageVector get() = Lucide.Bot
    val Pointer: ImageVector get() = Lucide.MousePointer2

    // What you do.
    val Plus: ImageVector get() = Lucide.Plus
    val Search: ImageVector get() = Lucide.Search
    val Scan: ImageVector get() = Lucide.ScanLine
    val Send: ImageVector get() = Lucide.ArrowUp
    val Stack: ImageVector get() = Lucide.ListPlus
    val Copy: ImageVector get() = Lucide.Copy
    val Trash: ImageVector get() = Lucide.Trash2
    val Cross: ImageVector get() = Lucide.X
    val Tick: ImageVector get() = Lucide.Check
    val Ticks: ImageVector get() = Lucide.CheckCheck
    val Open: ImageVector get() = Lucide.ExternalLink
    val Download: ImageVector get() = Lucide.Download
    val Unlink: ImageVector get() = Lucide.Unlink
    val Menu: ImageVector get() = Lucide.EllipsisVertical
    val Back: ImageVector get() = Lucide.ArrowLeft
    val Next: ImageVector get() = Lucide.ChevronRight
    val Down: ImageVector get() = Lucide.ChevronDown
    val Start: ImageVector get() = Lucide.ArrowUpToLine
    val End: ImageVector get() = Lucide.ArrowDownToLine
    val Turning: ImageVector get() = Lucide.LoaderCircle

    // The keys of a keyboard.
    val KeyUp: ImageVector get() = Lucide.ArrowUp
    val KeyDown: ImageVector get() = Lucide.ArrowDown
    val KeyLeft: ImageVector get() = Lucide.ArrowLeft
    val KeyRight: ImageVector get() = Lucide.ArrowRight
    val Enter: ImageVector get() = Lucide.CornerDownLeft
    val Backspace: ImageVector get() = Lucide.Delete
    val Shift: ImageVector get() = Lucide.ArrowBigUp
    val Tab: ImageVector get() = Lucide.ArrowRightToLine
    val More: ImageVector get() = Lucide.Ellipsis

    // Settings.
    val Sun: ImageVector get() = Lucide.Sun
    val Zzz: ImageVector get() = Lucide.Moon
    val Wave: ImageVector get() = Lucide.AudioLines
    val Lock: ImageVector get() = Lucide.Lock
    val Keys: ImageVector get() = Lucide.Vibrate
    val Width: ImageVector get() = Lucide.MoveHorizontal
    val Text: ImageVector get() = Lucide.ALargeSmall
    val Bigger: ImageVector get() = Lucide.AArrowUp
    val Smaller: ImageVector get() = Lucide.AArrowDown
    val Clock: ImageVector get() = Lucide.Clock
    val Info: ImageVector get() = Lucide.Info
    val Alert: ImageVector get() = Lucide.CircleAlert
    val Bang: ImageVector get() = Lucide.TriangleAlert

    // About.
    val Heart: ImageVector get() = Lucide.Heart
    val Code: ImageVector get() = Lucide.CodeXml
    val Book: ImageVector get() = Lucide.BookOpen
    val Licence: ImageVector get() = Lucide.Scale
    val Ideas: ImageVector get() = Lucide.Sparkles
    val Addons: ImageVector get() = Lucide.Puzzle
    val Key: ImageVector get() = Lucide.KeyRound
    val Font: ImageVector get() = Lucide.Type
    val Drawn: ImageVector get() = Lucide.Palette
    val Notices: ImageVector get() = Lucide.FileText
}
