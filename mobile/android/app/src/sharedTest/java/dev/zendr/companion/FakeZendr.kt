package dev.zendr.companion

import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.json.JSONArray
import org.json.JSONObject
import java.util.Collections

/** A pretend Zendr that answers what src/remote.rs does, and keeps what it was asked to do. */
class FakeZendr(private val name: String = "TEST-PC") {
    val token = "0123456789abcdef0123456789abcdef0123456789abcdef"
    val received: MutableList<String> = Collections.synchronizedList(mutableListOf())
    private val server = MockWebServer()
    @Volatile private var desk = desk()
    @Volatile private var rev = 1
    /** An older Zendr: no desk, only the list of sessions. */
    @Volatile var older = false

    val port get() = server.port
    val link get() = "zendr://pair?v=1&name=$name&port=$port&token=$token&hosts=127.0.0.1"

    /** Something changes on the computer. */
    fun change(edit: JSONObject.() -> Unit) {
        desk = JSONObject(desk.toString()).apply(edit)
        rev++
    }

    /** One of its agents changes its state. */
    fun status(terminal: String, status: String) = change {
        each(getJSONArray("spaces")) { s -> each(s.getJSONArray("tabs")) { t -> each(t.getJSONArray("terminals")) { if (it.getString("terminal") == terminal) it.put("status", status) } } }
    }

    fun got(what: String, vararg parts: String) = received.any { r -> r.startsWith(what) && parts.all { it in r } }

    fun start() {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                if (request.getHeader("Authorization") != "Bearer $token") return json("""{"error":"not paired"}""").setResponseCode(401)
                val path = request.path.orEmpty().substringBefore('?')
                val query = request.requestUrl
                if (request.method == "POST") {
                    received += path + " " + request.body.readUtf8()
                    if (path == "/api/start") return json("""{"space":"sp1","tab":"tb9","terminal":"t3"}""")
                    if (path == "/api/coordinator") change { getJSONObject("coordinator").put("terminal", "t9") }
                    return json("""{"ok":true}""")
                }
                return when (path) {
                    "/api/hello" -> json("""{"app":"zendr","version":"0.3.0","name":"$name","os":"windows"}""")
                    "/api/state" -> json(JSONObject().put("spaces", desk.getJSONArray("spaces")).toString())
                    "/api/desk" -> {
                        if (older) return json("""{"error":"no such route"}""").setResponseCode(404)
                        val until = System.currentTimeMillis() + 1000L * (query?.queryParameter("wait")?.toLongOrNull() ?: 0).coerceAtMost(3)
                        while (query?.queryParameter("since") == "r$rev") {
                            if (System.currentTimeMillis() > until) return json("""{"rev":"r$rev","same":true}""")
                            Thread.sleep(40)
                        }
                        json(JSONObject(desk.toString()).put("rev", "r$rev").toString())
                    }
                    "/api/read" -> json(screen(query?.queryParameter("terminal").orEmpty()))
                    "/api/suggest" -> json("""{"suggestions":["npm run dev","npm run build"]}""")
                    else -> json("""{"error":"no such route"}""").setResponseCode(404)
                }
            }
        }
        server.start()
    }

    fun stop() = server.shutdown()

    private fun json(body: String) = MockResponse().setHeader("Content-Type", "application/json").setBody(body)

    private fun each(a: JSONArray, f: (JSONObject) -> Unit) = (0 until a.length()).forEach { f(a.getJSONObject(it)) }

    private fun screen(terminal: String): String {
        val e = "\u001b"
        val text = when (terminal) {
            "t1" -> "$e[38;5;173m✻$e[0m $e[1mWriting the checkout tests$e[0m\r\n\r\n$e[32m●$e[0m Edited $e[1msrc/cart.ts$e[0m\r\n  $e[32m+ 24$e[0m  $e[31m- 6$e[0m\r\n\r\n$e[32m●$e[0m Bash($e[1mnpm test$e[0m)\r\n  $e[2m18 of 32 done…$e[0m\r\n\r\n$e[33m✶ Working… (42s)$e[0m"
            "t2" -> "$e[1mCodex$e[0m wants to run: npm test\r\n\r\n$e[36m>$e[0m 1. Yes\r\n  2. Yes, and don't ask again for npm\r\n  3. No, tell it what to do instead"
            else -> "$e[34mC:\\code\\web-shop$e[0m\r\n$e[32m❯$e[0m npm run dev\r\n\r\n  $e[32mready$e[0m on $e[36mhttp://localhost:3000$e[0m\r\n\r\n$e[34mC:\\code\\web-shop$e[0m\r\n$e[32m❯$e[0m "
        }
        val colors = listOf("#1d1f23", "#ff7a70", "#45ce7c", "#ffb340", "#5aa9ff", "#c792f5", "#45c8d6", "#d7dae0")
        return JSONObject().put("text", text).put("styled", true).put("cols", 60)
            .put("palette", JSONObject().put("fg", "#d7dae0").put("bg", "#141416").put("ansi", JSONArray(colors + colors))).toString()
    }

    companion object {
        /** What the desk is at first: two agents at work or waiting, a shell, and a finished one. */
        private fun desk() = JSONObject(
            """
            {"coordinator":{"terminal":null,"space":"sp9","always":false},
             "colors":{"space":{"sp1":"ansi4","sp2":"ansi6"},"agent":{}},
             "asks":{"t2":[{"id":"1","text":"Yes","label":"Yes"},{"id":"2","text":"Yes, and don't ask again for npm","label":"Always"},{"id":"3","text":"No, tell it what to do instead","label":"No"}]},
             "says":{"t1":"Writing the checkout tests, 18 of 32 done.","t2":"Wants to run npm test in web-shop.","t4":"Fixed the login redirect and pushed it."},
             "queue":{"t1":{"name":"Claude Code","items":[{"id":"q1","text":"Then update the README"}]}},
             "launch":{"team":false,"skip":false},
             "agents":[{"key":"claude","name":"Claude Code"},{"key":"codex","name":"Codex"},{"key":"gemini","name":"Gemini"}],
             "inbox":[{"id":"n1","at":${System.currentTimeMillis() - 60_000},"terminal":"t2","space":"web-shop","app":"codex","status":"blocked","title":"Needs you","body":"Run the tests","read":false},
                      {"id":"n2","at":${System.currentTimeMillis() - 900_000},"terminal":"t4","space":"api","app":"claude-code","status":"done","title":"Finished","body":"Login redirect","read":true}],
             "theme":{"dark":true,"colors":{"chrome":"#ff101c2c","background":"#ff0b1420","popover":"#ff16273c","raised":"#ff203550","border":"#ff2a4360","foreground":"#ffe6eef8","muted":"#ff9db2c9","dim":"#ff7189a3","accent":"#ff4fd1c5","accent_foreground":"#ff06201d","working":"#ffffc857","blocked":"#ffff7a90","done":"#ff66e08a","ansi1":"#ffff7a90","ansi2":"#ff66e08a","ansi3":"#ffffc857","ansi4":"#ff6cb6ff","ansi5":"#ffc792f5","ansi6":"#ff4fd1c5"}},
             "spaces":[
              {"id":"sp1","name":"web-shop","folder":"C:/code/web-shop","machine":null,"active":true,"tabs":[
                {"id":"tb1","name":"1","active":true,"terminals":[{"terminal":"t1","status":"working","app":"claude-code","name":null,"title":"Checkout tests"}]},
                {"id":"tb2","name":"2","active":false,"terminals":[{"terminal":"t2","status":"blocked","app":"codex","name":null,"title":"Run the tests"}]},
                {"id":"tb3","name":"server","active":false,"terminals":[{"terminal":"t3","status":null,"app":null,"name":null,"title":"npm run dev"}]}]},
              {"id":"sp2","name":"api","folder":"C:/code/api","machine":null,"active":false,"tabs":[
                {"id":"tb4","name":"1","active":true,"terminals":[{"terminal":"t4","status":"done","app":"claude-code","name":null,"title":"Login redirect"}]}]},
              {"id":"sp9","name":"Coordinator","folder":"C:/code","machine":null,"active":false,"tabs":[
                {"id":"tb9","name":"1","active":true,"terminals":[{"terminal":"t9","status":"idle","app":"claude-code","name":null,"title":"Coordinator"}]}]}]}
            """.trimIndent(),
        )
    }
}
