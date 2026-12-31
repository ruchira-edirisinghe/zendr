package dev.zendr.companion

import java.io.ByteArrayOutputStream
import java.io.IOException

/** One HTTP/1.1 exchange as bytes, for a connection that isn't a socket ([Anywhere]). */
object Http {
    class Answer(val code: Int, val body: String)

    fun request(method: String, path: String, token: String, body: String?): ByteArray {
        val content = body?.toByteArray()
        val head = buildString {
            append("$method $path HTTP/1.1\r\nHost: zendr\r\nAuthorization: Bearer $token\r\nAccept: application/json\r\nConnection: close\r\n")
            if (content != null) append("Content-Type: application/json\r\nContent-Length: ${content.size}\r\n")
            append("\r\n")
        }
        return head.toByteArray() + (content ?: ByteArray(0))
    }

    fun answer(bytes: ByteArray): Answer {
        val end = (0..bytes.size - 4).firstOrNull {
            bytes[it] == CR && bytes[it + 1] == LF && bytes[it + 2] == CR && bytes[it + 3] == LF
        } ?: throw IOException("the answer was cut off")
        val lines = String(bytes, 0, end, Charsets.ISO_8859_1).split("\r\n")
        val code = lines[0].split(' ').getOrNull(1)?.toIntOrNull() ?: throw IOException("not an answer")
        val headers = lines.drop(1).associate { it.substringBefore(':').trim().lowercase() to it.substringAfter(':').trim() }
        val rest = bytes.copyOfRange(end + 4, bytes.size)
        if (headers["transfer-encoding"]?.lowercase()?.contains("chunked") == true) return Answer(code, String(chunks(rest)))
        val length = headers["content-length"]?.toIntOrNull()
        if (length != null && rest.size < length) throw IOException("the answer was cut off")
        return Answer(code, String(rest, 0, length ?: rest.size))
    }

    private fun chunks(b: ByteArray): ByteArray {
        val out = ByteArrayOutputStream()
        var i = 0
        while (true) {
            val eol = (i until b.size - 1).firstOrNull { b[it] == CR && b[it + 1] == LF } ?: throw IOException("the answer was cut off")
            val n = String(b, i, eol - i, Charsets.ISO_8859_1).substringBefore(';').trim().toIntOrNull(16) ?: throw IOException("not an answer")
            if (n == 0) return out.toByteArray()
            if (n < 0 || eol + 2 + n > b.size) throw IOException("the answer was cut off")
            out.write(b, eol + 2, n)
            i = eol + 2 + n + 2
        }
    }

    private const val CR = '\r'.code.toByte()
    private const val LF = '\n'.code.toByte()
}
