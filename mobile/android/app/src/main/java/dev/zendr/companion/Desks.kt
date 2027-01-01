package dev.zendr.companion

import androidx.compose.runtime.mutableStateMapOf
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/** One of the answers an agent waits for: [key] is what picking it presses. */
data class Answer(val key: String, val text: String, val label: String) {
    /** Its key is one to press; else it's an answer without a number ("menu:Yes, I trust this folder"). */
    val numbered get() = !key.startsWith("menu:")
}

/** A session on the computer's session bridge, by the name the others call it. */
data class Peer(val name: String, val role: String?, val terminal: String?)

/** One message between sessions ([from] "user": written by you). [cut]: only its start is known. */
data class Said(val id: String, val at: Long, val kind: String, val from: String, val to: List<String>, val text: String, val cut: Boolean = false) {
    val mine get() = from == ME

    companion object {
        /** You, on the bridge. */
        const val ME = "user"

        fun fromJson(j: JSONObject): Said? {
            val to = j.optJSONArray("to")
            return Said(
                j.optString("id").ifEmpty { return null }, j.optLong("at"), j.optString("kind", "message"), j.optString("from", "?"),
                if (to == null) emptyList() else (0 until to.length()).map { to.optString(it) }, j.optString("text"), j.optBoolean("cut"),
            )
        }
    }
}

/** Who is on the bridge, what was said last, and a mark ([rev]) that changes with the chat. */
data class Bridge(val peers: List<Peer>, val last: Said?, val rev: String?)

/** Something kept for an agent until it's free ([at]: not before then). */
data class Queued(val id: String, val text: String, val at: Long? = null, val failed: Boolean = false)

/** An agent that can be started on the computer. */
data class Offer(val key: String, val name: String)

/** One line of the computer's own inbox. */
data class Entry(
    val id: String, val at: Long, val terminal: String?, val space: String?, val app: String?,
    val status: String?, val title: String, val body: String?, val read: Boolean,
)

/**
 * A computer's desk as it is now: what its window shows, in the phone's shape. [live] is false for
 * an older Zendr, which only lists its sessions.
 */
data class Desk(
    val rev: String?,
    val spaces: List<Space>,
    val live: Boolean = false,
    val coordinator: String? = null,
    val coordinatorSpace: String? = null,
    val always: Boolean = false,
    val spaceColors: Map<String, String> = emptyMap(),
    val agentColors: Map<String, String> = emptyMap(),
    val asks: Map<String, List<Answer>> = emptyMap(),
    val says: Map<String, String> = emptyMap(),
    /** Null when the computer has the queue turned off. */
    val queue: Map<String, List<Queued>>? = null,
    val team: Boolean = false,
    val skip: Boolean = false,
    val agents: List<Offer> = emptyList(),
    val inbox: List<Entry> = emptyList(),
    val theme: JSONObject? = null,
    /** Null from a Zendr that doesn't tell. */
    val bridge: Bridge? = null,
) {
    /** The spaces you work in (the coordinator's own is the hub's). */
    val yours: List<Space> get() = if (coordinatorSpace == null) spaces else spaces.filterNot { it.id == coordinatorSpace }
    val sessions: List<Session> get() = yours.flatMap { it.sessions }

    fun session(terminal: String): Session? = spaces.firstNotNullOfOrNull { s -> s.sessions.firstOrNull { it.terminal == terminal } }

    /** What an agent waits to hear, while it does. */
    fun answers(s: Session): List<Answer> = if (s.status == "blocked") asks[s.terminal].orEmpty() else emptyList()

    companion object {
        private fun strings(j: JSONObject?): Map<String, String> =
            j?.keys()?.asSequence()?.mapNotNull { k -> (j.opt(k) as? String)?.takeIf { it.isNotBlank() }?.let { k to it } }?.toMap().orEmpty()

        private fun <T> each(a: JSONArray?, make: (JSONObject) -> T?): List<T> =
            if (a == null) emptyList() else (0 until a.length()).mapNotNull { a.optJSONObject(it)?.let(make) }

        private fun JSONObject.text(k: String) = optString(k).takeIf { it.isNotEmpty() && it != "null" }

        /** What `/api/desk` answers (src/phone.rs on the computer). */
        fun parse(j: JSONObject): Desk {
            val coordinator = j.optJSONObject("coordinator")
            val colors = j.optJSONObject("colors")
            val asks = j.optJSONObject("asks")
            val queue = j.optJSONObject("queue")
            val launch = j.optJSONObject("launch")
            return Desk(
                rev = j.text("rev"), spaces = parseState(j), live = true,
                coordinator = coordinator?.text("terminal"), coordinatorSpace = coordinator?.text("space"), always = coordinator?.optBoolean("always") == true,
                spaceColors = strings(colors?.optJSONObject("space")), agentColors = strings(colors?.optJSONObject("agent")),
                asks = asks?.keys()?.asSequence()?.associateWith { t ->
                    each(asks.optJSONArray(t)) { a -> a.text("id")?.let { Answer(it, a.optString("text"), a.text("label") ?: a.optString("text")) } }
                }.orEmpty(),
                says = strings(j.optJSONObject("says")),
                queue = queue?.keys()?.asSequence()?.associateWith { t ->
                    each(queue.optJSONObject(t)?.optJSONArray("items")) { i ->
                        i.text("id")?.let { Queued(it, i.optString("text"), i.optLong("at").takeIf { at -> at > 0 }, i.optBoolean("failed")) }
                    }
                },
                team = launch?.optBoolean("team") == true, skip = launch?.optBoolean("skip") == true,
                agents = each(j.optJSONArray("agents")) { a -> a.text("key")?.let { Offer(it, a.text("name") ?: it) } },
                inbox = each(j.optJSONArray("inbox")) { e ->
                    e.text("id")?.let {
                        Entry(it, e.optLong("at"), e.text("terminal"), e.text("space"), e.text("app"), e.text("status"), e.optString("title"), e.text("body"), e.optBoolean("read"))
                    }
                },
                theme = j.optJSONObject("theme"),
                bridge = j.optJSONObject("bridge")?.let { b ->
                    Bridge(each(b.optJSONArray("peers")) { p -> p.text("name")?.let { Peer(it, p.text("role"), p.text("terminal")) } }, b.optJSONObject("last")?.let(Said::fromJson), b.text("rev"))
                },
            )
        }
    }
}

/** What the phone knows of one computer: its desk, and what's wrong when it can't be reached. */
data class Look(val desk: Desk? = null, val error: String? = null, val problem: Problem? = null, val misses: Int = 0) {
    /** Heard from at least once, or tried. */
    val settled get() = desk != null || problem != null
    val online get() = desk != null && problem == null
}

/**
 * Every paired computer's desk, kept as it is there: each computer is asked once and answers as
 * soon as something changes, so the phone follows it within a moment without asking over and over.
 * Runs while the app is in front, and for the alerts while they're on.
 */
object Desks {
    /** What the computer waits for a change before it says there was none (seconds). */
    const val WAIT = 20

    val looks = mutableStateMapOf<String, Look>()

    /** Told of each new desk (the alerts). */
    @Volatile var onDesk: ((Computer, Desk) -> Unit)? = null

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val holders = HashSet<String>()
    private val jobs = HashMap<String, Job>()

    /** Something to tell a computer that outlives the screen it's about. */
    fun later(block: suspend () -> Unit) { scope.launch { runCatching { block() } } }

    fun of(computer: String?): Look = computer?.let { looks[it] } ?: Look()

    /** Follow the computers for [who] until it lets go. */
    @Synchronized
    fun hold(store: Store, who: String) {
        holders += who
        refresh(store)
    }

    @Synchronized
    fun release(who: String) {
        holders -= who
        if (holders.isEmpty()) {
            jobs.values.forEach { it.cancel() }
            jobs.clear()
        }
    }

    /** Asks again at once: [only] this computer, or each of them (and forgets the ones you removed). */
    @Synchronized
    fun refresh(store: Store, only: String? = null) {
        if (holders.isEmpty()) return
        val ids = store.computers().map { it.id }
        (jobs.keys - ids.toSet()).forEach { jobs.remove(it)?.cancel(); looks.remove(it) }
        for (id in ids) {
            if (only != null && id != only) continue
            val old = jobs[id]
            jobs[id] = scope.launch {
                old?.cancelAndJoin()
                follow(store, id)
            }
        }
    }

    private suspend fun follow(store: Store, id: String) {
        var rev: String? = null
        while (scope.isActive) {
            val c = store.computers().firstOrNull { it.id == id } ?: return
            try {
                val desk = Api.desk(store, c, rev, if (rev == null) 0 else WAIT)
                // What the screens draw from changes on their own thread, so none of them misses it.
                if (desk != null) withContext(Dispatchers.Main) {
                    looks[id] = Look(desk)
                    rev = desk.rev
                    if (desk.live) {
                        Appearance.learn(store, desk.theme)
                        Feed.sync(store, c, desk)
                    } else {
                        Feed.observe(store, c, desk.spaces)
                    }
                    onDesk?.invoke(c, desk)
                } else withContext(Dispatchers.Main) {
                    looks[id]?.takeIf { it.problem != null }?.let { looks[id] = Look(it.desk) }
                }
                // An older Zendr answers at once: ask it now and then.
                if (rev == null) delay(2500)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                val was = looks[id] ?: Look()
                val misses = was.misses + 1
                withContext(Dispatchers.Main) { looks[id] = Look(was.desk, e.message, e.problem(), misses) }
                rev = null
                delay((2000L * misses).coerceAtMost(10_000L))
            }
        }
    }
}
