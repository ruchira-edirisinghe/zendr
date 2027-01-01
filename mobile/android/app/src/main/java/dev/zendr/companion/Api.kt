package dev.zendr.companion

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.net.URLDecoder
import java.net.URLEncoder
import java.util.UUID

/**
 * A computer this phone is paired with: its Zendr answers by its key from any network ([node]),
 * and on one of [hosts] at [port] where the phone shares a network with it.
 */
data class Computer(
    val id: String,
    val name: String,
    val hosts: List<String>,
    val port: Int,
    val token: String,
    val lastHost: String? = null,
    val node: String? = null,
) {
    /** The six letters its Settings → Phone shows under the code (src/remote.rs `short_code`). */
    val code: String get() = token.take(6).uppercase()

    fun toJson(): JSONObject = JSONObject()
        .put("id", id).put("name", name).put("hosts", JSONArray(hosts)).put("port", port)
        .put("token", token).put("lastHost", lastHost).put("node", node)

    companion object {
        fun fromJson(j: JSONObject) = Computer(
            id = j.getString("id"),
            name = j.optString("name", "Computer"),
            hosts = j.optJSONArray("hosts")?.let { a -> (0 until a.length()).map { a.getString(it) } } ?: emptyList(),
            port = j.optInt("port", 7425),
            token = j.getString("token"),
            lastHost = j.optString("lastHost").takeIf { it.isNotEmpty() && it != "null" },
            node = j.optString("node").takeIf { it.isNotEmpty() && it != "null" },
        )

        /** zendr://pair?v=1&name=…&port=…&token=…&hosts=a,b&node=… (what the computer's QR code holds). */
        fun fromLink(link: String): Computer? {
            // Plain Java parsing (no android.net.Uri), so it's tested off a device.
            val uri = runCatching { URI(link.trim()) }.getOrNull() ?: return null
            if (uri.scheme != "zendr" || uri.host != "pair") return null
            val q = (uri.rawQuery ?: return null).split('&').mapNotNull { part ->
                val i = part.indexOf('=')
                if (i <= 0) null else URLDecoder.decode(part.substring(0, i), "UTF-8") to URLDecoder.decode(part.substring(i + 1), "UTF-8")
            }.toMap()
            val token = q["token"]?.takeIf { it.length >= 16 && it.all(Char::isLetterOrDigit) } ?: return null
            val hosts = q["hosts"].orEmpty().split(',').map { it.trim() }.filter { it.isNotEmpty() }
            // Its key, from Zendr 0.3 on: enough by itself, from any network.
            val node = q["node"]?.takeIf { it.length in 32..64 && it.all { c -> c in 'a'..'z' || c in '0'..'9' } }
            if (hosts.isEmpty() && node == null) return null
            val port = q["port"]?.toIntOrNull()?.takeIf { it in 1..65535 } ?: 7425
            return Computer(
                id = UUID.randomUUID().toString(),
                name = q["name"]?.takeIf { it.isNotBlank() } ?: "Computer",
                hosts = hosts,
                port = port,
                token = token,
                node = node,
            )
        }
    }
}

/** The paired computers and the alerts switch, kept in the app's private storage. */
class Store(context: Context) {
    private val prefs = context.getSharedPreferences("zendr", Context.MODE_PRIVATE)

    fun computers(): List<Computer> {
        val raw = prefs.getString("computers", null) ?: return emptyList()
        return runCatching {
            val a = JSONArray(raw)
            (0 until a.length()).map { Computer.fromJson(a.getJSONObject(it)) }
        }.getOrDefault(emptyList())
    }

    fun save(list: List<Computer>) {
        prefs.edit().putString("computers", JSONArray(list.map { it.toJson() }).toString()).apply()
    }

    /** Adds it, or replaces the same computer paired before (its key, else its name and address). */
    fun add(c: Computer): Computer {
        val old = computers().firstOrNull {
            if (it.node != null && c.node != null) it.node == c.node
            else it.name == c.name && (it.hosts.toSet() == c.hosts.toSet() || it.hosts.any(c.hosts::contains))
        }
        val saved = if (old != null) c.copy(id = old.id) else c
        save(computers().filterNot { it.id == saved.id } + saved)
        return saved
    }

    fun remove(id: String) = save(computers().filterNot { it.id == id })

    fun remember(id: String, host: String) {
        save(computers().map { if (it.id == id) it.copy(lastHost = host) else it })
    }

    var alerts: Boolean
        get() = prefs.getBoolean("alerts", false)
        set(v) = prefs.edit().putBoolean("alerts", v).apply()

    /** The sound an alert plays (see [AlertSounds]). */
    fun sound(kind: AlertKind): String = prefs.getString("sound-${kind.key}", null) ?: kind.usual
    fun setSound(kind: AlertKind, sound: String) = prefs.edit().putString("sound-${kind.key}", sound).apply()

    /** The terminal's text size in sp; 0 is the usual one (or what fits the computer's width). */
    var textSize: Float
        get() = prefs.getFloat("textSize", 0f)
        set(v) = prefs.edit().putFloat("textSize", v).apply()

    /** An open terminal is laid out for this phone's width; off, it keeps the computer's. */
    var ownWidth: Boolean
        get() = prefs.getBoolean("ownWidth", true)
        set(v) = prefs.edit().putBoolean("ownWidth", v).apply()

    /** When the sessions' chat on a computer was last read here (ms). */
    fun chatRead(computer: String): Long = prefs.getLong("chat-$computer", 0L)
    fun setChatRead(computer: String, at: Long) = prefs.edit().putLong("chat-$computer", at).apply()

    /** "system", "light", "dark" or "computer" (see [Appearance]). */
    var theme: String
        get() = prefs.getString("theme", null) ?: "system"
        set(v) = prefs.edit().putString("theme", v).apply()

    /** The computer's theme as it last was (JSON), for "Computer" above. */
    var computerTheme: String
        get() = prefs.getString("computerTheme", null) ?: "{}"
        set(v) = prefs.edit().putString("computerTheme", v).apply()

    /** The computer you were last on. */
    var current: String?
        get() = prefs.getString("current", null)
        set(v) = prefs.edit().putString("current", v).apply()

    /** Spaces folded on the phone ("computer/space"). */
    var folded: Set<String>
        get() = prefs.getStringSet("folded", null).orEmpty()
        set(v) = prefs.edit().putStringSet("folded", v).apply()

    /** The screen stays on while a terminal is open. */
    var awake: Boolean
        get() = prefs.getBoolean("awake", true)
        set(v) = prefs.edit().putBoolean("awake", v).apply()

    /** A light tap under your finger for keys and answers. */
    var haptics: Boolean
        get() = prefs.getBoolean("haptics", true)
        set(v) = prefs.edit().putBoolean("haptics", v).apply()

    /** Asks for the phone's own lock (fingerprint, face or PIN) before it opens. */
    var lock: Boolean
        get() = prefs.getBoolean("lock", false)
        set(v) = prefs.edit().putBoolean("lock", v).apply()

    /** Which alerts come at all. */
    fun wants(kind: AlertKind): Boolean = prefs.getBoolean("want-${kind.key}", true)
    fun setWants(kind: AlertKind, on: Boolean) = prefs.edit().putBoolean("want-${kind.key}", on).apply()

    /** Between these two, alerts come without a sound (minutes of the day). */
    var quiet: Boolean
        get() = prefs.getBoolean("quiet", false)
        set(v) = prefs.edit().putBoolean("quiet", v).apply()
    var quietFrom: Int
        get() = prefs.getInt("quietFrom", 22 * 60)
        set(v) = prefs.edit().putInt("quietFrom", v).apply()
    var quietTo: Int
        get() = prefs.getInt("quietTo", 7 * 60)
        set(v) = prefs.edit().putInt("quietTo", v).apply()

    /** Entries of a computer's inbox you removed here. */
    var dismissed: List<String>
        get() = prefs.getString("dismissed", null)?.split('\n').orEmpty()
        set(v) = prefs.edit().putString("dismissed", v.takeLast(300).joinToString("\n")).apply()

    /** When the app last asked GitHub for a new version (ms). */
    var updateCheckedAt: Long
        get() = prefs.getLong("updateCheckedAt", 0L)
        set(v) = prefs.edit().putLong("updateCheckedAt", v).apply()

    /** The notifications list, newest first (see [Feed]). */
    var notesJson: String
        get() = prefs.getString("notes", null) ?: "[]"
        set(v) = prefs.edit().putString("notes", v).apply()

    /** The newest version already in the notifications list. */
    var notedVersion: String?
        get() = prefs.getString("notedVersion", null)
        set(v) = prefs.edit().putString("notedVersion", v).apply()

    /** A version you chose to skip: no popup for it. */
    var skipVersion: String?
        get() = prefs.getString("skipVersion", null)
        set(v) = prefs.edit().putString("skipVersion", v).apply()
}

/** What kind of trouble reaching a computer is: each has its own screen and way out. */
enum class Problem {
    /** It didn't answer: no internet on one side, the computer asleep, Zendr closed. */
    Offline,
    /** The computer has a new pairing code, so this phone's token stopped working. */
    Unpaired,
    /** The session isn't there any more. */
    Gone,
    /** Zendr on the computer doesn't know what the app asked: it's older than the app. */
    Outdated,
    /** Zendr answered with an error of its own. */
    Server,
    /** The computer isn't paired with this phone (forgotten since). */
    Missing,
}

class ApiError(message: String, val kind: Problem = Problem.Server) : Exception(message) {
    val unpaired get() = kind == Problem.Unpaired
}

/** The kind of trouble behind a failed call (anything but the computer's own answer is offline). */
fun Throwable.problem(): Problem = (this as? ApiError)?.kind ?: Problem.Offline

object Api {
    /** Stands for the computer's key among its addresses ([Computer.lastHost]). */
    const val BY_KEY = "key"
    private const val PATIENCE = 20_000L

    /** The ways to reach it: the one that worked last, its key, then each address. */
    fun ways(c: Computer): List<String> =
        (listOfNotNull(c.lastHost, BY_KEY.takeIf { c.node != null }) + c.hosts).distinct().filter { it != BY_KEY || c.node != null }

    /** What to say when nothing answered. */
    fun unreachable(c: Computer): String =
        if (c.node != null) "Can't reach ${c.name}. Check that it's on, with Zendr open."
        else "Can't reach ${c.name}. It was paired by an older Zendr: update it there, then scan its code again."

    /** Calls the computer, one way after another until it answers. */
    suspend fun call(
        store: Store?,
        c: Computer,
        method: String,
        path: String,
        body: JSONObject? = null,
        /** How long its answer may take (ms). */
        patience: Long = PATIENCE,
    ): JSONObject = withContext(Dispatchers.IO) {
        var refused: String? = null
        for (host in ways(c)) {
            try {
                val r = if (host == BY_KEY) {
                    Http.answer(Anywhere.request(c.node!!, Http.request(method, path, c.token, body?.toString()), patience)).let { check(it.code, it.body) }
                } else {
                    request(host, c.port, c.token, method, path, body, patience)
                }
                if (host != c.lastHost) store?.remember(c.id, host)
                return@withContext r
            } catch (e: Refused) {
                refused = e.message
            } catch (e: Unsure) {
                // It may have arrived: another try could type it twice.
                if (body != null) throw ApiError("${c.name} stopped answering. Look at the screen before sending it again.", Problem.Offline)
            } catch (e: IOException) {
                // Not this address: try the next.
            }
        }
        throw ApiError(refused ?: unreachable(c), Problem.Offline)
    }

    private class Refused(message: String) : IOException(message)

    /** The request went out, and no answer came. */
    class Unsure(cause: Throwable) : IOException("no answer", cause)

    private fun request(host: String, port: Int, token: String, method: String, path: String, body: JSONObject?, patience: Long): JSONObject {
        val h = if (host.contains(':') && !host.startsWith("[")) "[$host]" else host
        val conn = URL("http://$h:$port$path").openConnection() as HttpURLConnection
        try {
            conn.connectTimeout = 3500
            conn.readTimeout = patience.toInt()
            conn.requestMethod = method
            conn.setRequestProperty("Authorization", "Bearer $token")
            conn.setRequestProperty("Accept", "application/json")
            if (body != null) {
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", "application/json")
            }
            conn.connect()
            val (code, text) = try {
                if (body != null) conn.outputStream.use { it.write(body.toString().toByteArray()) }
                conn.responseCode to (if (conn.responseCode < 400) conn.inputStream else conn.errorStream)?.bufferedReader()?.use { it.readText() }.orEmpty()
            } catch (e: IOException) {
                throw Unsure(e)
            }
            return check(code, text)
        } finally {
            conn.disconnect()
        }
    }

    /** The answer, or the trouble it tells of. */
    private fun check(code: Int, text: String): JSONObject {
        val json = runCatching { JSONObject(text) }.getOrDefault(JSONObject())
        when {
            code == 401 -> throw ApiError("This phone isn't paired with it any more. Scan its code again.", Problem.Unpaired)
            // It doesn't answer on this address: another may work.
            code == 403 -> throw Refused(errorText(json) ?: "That computer doesn't answer this phone here.")
            code == 404 -> throw ApiError("Zendr on the computer is older than this app. Update it there.", Problem.Outdated)
            code >= 400 -> {
                val said = errorText(json) ?: "The computer said: error $code"
                throw ApiError(said, if (said.contains("no terminal", ignoreCase = true)) Problem.Gone else Problem.Server)
            }
        }
        return json
    }

    fun errorText(j: JSONObject): String? = when (val e = j.opt("error")) {
        is String -> e
        is JSONObject -> e.optString("message").takeIf { it.isNotEmpty() }
        else -> null
    }

    suspend fun hello(store: Store?, c: Computer) = call(store, c, "GET", "/api/hello")
    suspend fun state(store: Store?, c: Computer) = parseState(call(store, c, "GET", "/api/state"))

    /**
     * The computer's desk, as soon as it isn't [since] any more; null when nothing changed for
     * [wait] seconds. An older Zendr has no desk: its sessions, at once.
     */
    suspend fun desk(store: Store?, c: Computer, since: String?, wait: Int): Desk? {
        val query = if (since == null) "" else "?since=${URLEncoder.encode(since, "UTF-8")}&wait=$wait"
        val j = try {
            call(store, c, "GET", "/api/desk$query", patience = wait * 1000L + 10_000L)
        } catch (e: ApiError) {
            if (e.kind != Problem.Outdated) throw e
            return Desk(rev = null, spaces = state(store, c))
        }
        return if (j.optBoolean("same")) null else Desk.parse(j)
    }

    /** Starts a session: [agent] by its key, or a shell. Its terminal's address, once it's there. */
    suspend fun start(store: Store?, c: Computer, space: String?, agent: String?, team: Boolean, skip: Boolean): String? {
        val body = JSONObject().put("space", space).put("agent", agent)
        if (agent == "claude") body.put("team", team).put("skip", skip)
        return call(store, c, "POST", "/api/start", body).optString("terminal").takeIf { it.isNotEmpty() && it != "null" }
    }

    /** Keeps [text] for an agent until it's free ([at]: and not before then). */
    suspend fun queue(store: Store?, c: Computer, s: Session, text: String, at: Long? = null) =
        call(store, c, "POST", "/api/queue", JSONObject().put("terminal", s.terminal).put("name", s.title).put("text", text).put("at", at))

    suspend fun unqueue(store: Store?, c: Computer, terminal: String, id: String) =
        call(store, c, "POST", "/api/queue", JSONObject().put("terminal", terminal).put("remove", id))

    /** Marks these read in the computer's inbox too, or all of it. */
    suspend fun seen(store: Store?, c: Computer, ids: List<String>?) =
        call(store, c, "POST", "/api/inbox", JSONObject().put("ids", ids?.let { JSONArray(it) }))

    /** How Claude Code starts, on the computer and here. */
    suspend fun launch(store: Store?, c: Computer, team: Boolean, skip: Boolean) =
        call(store, c, "POST", "/api/launch", JSONObject().put("team", team).put("skip", skip))

    /** Starts the coordinator when it isn't running. */
    suspend fun coordinator(store: Store?, c: Computer) = call(store, c, "POST", "/api/coordinator", JSONObject())

    suspend fun read(store: Store?, c: Computer, terminal: String, lines: Int = 120): String =
        call(store, c, "GET", "/api/read?terminal=${URLEncoder.encode(terminal, "UTF-8")}&lines=$lines").optString("text")

    /**
     * A terminal's screen and recent history. A computer that can (Zendr 0.3 and later) sends it
     * with its colours and its theme; an older one, plain text. With [fit] it's laid out in that
     * size for as long as it's read; [claim] takes it back from someone using it on the computer.
     */
    suspend fun screen(store: Store?, c: Computer, terminal: String, lines: Int = 300, fit: Fit? = null, claim: Boolean = false): ScreenText {
        val size = if (fit == null) "" else "&fit=${fit.cols}x${fit.rows}" + if (claim) "&claim=1" else ""
        val j = call(store, c, "GET", "/api/read?terminal=${URLEncoder.encode(terminal, "UTF-8")}&lines=$lines&styled=1$size")
        return ScreenText(
            text = j.optString("text"),
            styled = j.optBoolean("styled", false),
            cols = j.optInt("cols", 0),
            palette = Palette.fromJson(j.optJSONObject("palette")),
            rows = j.optInt("rows", 0),
            fit = if (j.has("fit")) j.optBoolean("fit") else null,
            full = j.optBoolean("full"),
        )
    }

    /**
     * Turns the wheel of a program that scrolls itself, [times] times [steps] (up; less than 0 is
     * down): its screen after each, until nothing moves.
     */
    suspend fun scroll(store: Store?, c: Computer, terminal: String, steps: Int, times: Int): List<String> {
        val a = call(store, c, "POST", "/api/scroll", JSONObject().put("terminal", terminal).put("steps", steps).put("times", times)).optJSONArray("screens") ?: return emptyList()
        return (0 until a.length()).map { a.optString(it) }
    }

    /** Back down to where it was before [scroll]. */
    suspend fun newest(store: Store?, c: Computer, terminal: String) = call(store, c, "POST", "/api/scroll", JSONObject().put("terminal", terminal).put("end", true))

    /** This phone closed it: the computer lays it out for its own window again. */
    suspend fun left(store: Store?, c: Computer, terminal: String) = call(store, c, "POST", "/api/left", JSONObject().put("terminal", terminal))

    /** Gives an agent the answer: its number, or, for a question without numbers, the answer itself. */
    suspend fun answer(store: Store?, c: Computer, terminal: String, a: Answer) =
        if (a.numbered) keys(store, c, terminal, listOf(a.key)) else call(store, c, "POST", "/api/answer", JSONObject().put("terminal", terminal).put("id", a.key))

    /** What the sessions say to each other, oldest first. */
    suspend fun chat(store: Store?, c: Computer): List<Said> {
        val a = call(store, c, "GET", "/api/chat").optJSONArray("messages") ?: return emptyList()
        return (0 until a.length()).mapNotNull { a.optJSONObject(it)?.let(Said::fromJson) }
    }

    /** Says [text] to the sessions named in [to]. */
    suspend fun say(store: Store?, c: Computer, to: List<String>, text: String) = call(store, c, "POST", "/api/say", JSONObject().put("to", JSONArray(to)).put("text", text))

    /** Commands from the computer's history that start with [prefix], best first (none from older ones). */
    suspend fun suggest(store: Store?, c: Computer, prefix: String, limit: Int = 3): List<String> {
        if (prefix.isBlank()) return emptyList()
        val j = runCatching {
            call(store, c, "GET", "/api/suggest?prefix=${URLEncoder.encode(prefix, "UTF-8")}&limit=$limit")
        }.getOrNull() ?: return emptyList()
        val a = j.optJSONArray("suggestions") ?: return emptyList()
        return (0 until a.length()).map { a.optString(it) }.filter { it.length > prefix.length && it.startsWith(prefix) }
    }

    /** Types [text] and presses Enter; [force] answers even an agent that's waiting on you. */
    suspend fun send(store: Store?, c: Computer, terminal: String, text: String, force: Boolean = false) =
        call(store, c, "POST", "/api/send", JSONObject().put("terminal", terminal).put("text", text).put("force", force))

    suspend fun keys(store: Store?, c: Computer, terminal: String, keys: List<String>) =
        call(store, c, "POST", "/api/keys", JSONObject().put("terminal", terminal).put("keys", JSONArray(keys)))

    suspend fun focus(store: Store?, c: Computer, terminal: String) =
        call(store, c, "POST", "/api/focus", JSONObject().put("terminal", terminal))
}

/** One running terminal: an agent or a shell. [status]: idle, working, blocked (needs you), done. */
data class Session(
    val terminal: String,
    val title: String,
    val app: String?,
    val status: String?,
    val tab: String,
    /** What its window title says it's on, when it says anything. */
    val doing: String? = null,
)

data class Space(val id: String, val name: String, val sessions: List<Session>, val folder: String? = null, val machine: String? = null, val active: Boolean = false)

/** A terminal's size in characters. */
data class Fit(val cols: Int, val rows: Int)

/**
 * What `/api/read` sent: the text (with colour escapes when [styled]) and the terminal's size.
 * [fit]: whether it has the size this phone asked for (null from an older Zendr, which can't).
 * [full]: a program that keeps its history to itself and scrolls it by the wheel ([Api.scroll]).
 */
data class ScreenText(val text: String, val styled: Boolean, val cols: Int, val palette: Palette?, val rows: Int = 0, val fit: Boolean? = null, val full: Boolean = false)

private val APP_NAMES = mapOf(
    "claude-code" to "Claude Code", "codex" to "Codex", "gemini" to "Gemini", "opencode" to "opencode",
    "amp" to "Amp", "pi" to "Pi", "cursor-agent" to "Cursor",
)

/** What an agent's program is called. */
fun appName(app: String?): String? = app?.let { APP_NAMES[it] ?: it.replaceFirstChar(Char::uppercase) }

fun parseState(j: JSONObject): List<Space> {
    val spaces = j.optJSONArray("spaces") ?: return emptyList()
    return (0 until spaces.length()).map { i ->
        val s = spaces.getJSONObject(i)
        val tabs = s.optJSONArray("tabs") ?: JSONArray()
        val sessions = (0 until tabs.length()).flatMap { ti ->
            val tab = tabs.getJSONObject(ti)
            val tabName = tab.optString("name")
            val terms = tab.optJSONArray("terminals") ?: JSONArray()
            (0 until terms.length()).map { k ->
                val t = terms.getJSONObject(k)
                val app = t.optString("app").takeIf { it.isNotEmpty() && it != "null" }
                val named = t.optString("name").takeIf { it.isNotEmpty() && it != "null" }
                val title = named ?: app?.let { APP_NAMES[it] ?: it }
                    ?: tabName.takeIf { it.isNotEmpty() && !it.all(Char::isDigit) } ?: "Terminal"
                Session(
                    terminal = t.getString("terminal"),
                    title = title,
                    app = app,
                    status = t.optString("status").takeIf { it.isNotEmpty() && it != "null" },
                    tab = tabName,
                    doing = t.optString("title").takeIf { it.isNotBlank() && it != "null" && !it.equals(title, ignoreCase = true) },
                )
            }
        }
        fun text(k: String) = s.optString(k).takeIf { it.isNotEmpty() && it != "null" }
        Space(s.optString("id"), s.optString("name", "Space"), sessions, text("folder"), text("machine"), s.optBoolean("active"))
    }
}

fun statusLabel(status: String?): String = when (status) {
    "blocked" -> "Needs you"
    "working" -> "Working"
    "done" -> "Done"
    "idle" -> "Idle"
    else -> "Shell"
}
