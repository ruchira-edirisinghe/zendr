package dev.zendr.companion

import android.content.Context
import computer.iroh.BiStream
import computer.iroh.Connection
import computer.iroh.Endpoint
import computer.iroh.EndpointAddr
import computer.iroh.EndpointId
import computer.iroh.EndpointOptions
import computer.iroh.IrohAndroid
import computer.iroh.presetN0
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeout
import java.io.IOException

/**
 * Reaching a computer from any network, without a VPN: over iroh, by the key in its pairing code
 * (src/anywhere.rs on the computer). The two meet through a relay and then talk straight to each
 * other when their networks allow it; either way it's encrypted end to end. Each request is one
 * stream on the connection, carrying plain HTTP to the phone server there.
 */
object Anywhere {
    private val ALPN = "zendr/companion/1".toByteArray()
    private const val CONNECT_MS = 15_000L
    private const val ANSWER_MS = 20_000L
    private const val MOST = 16_777_216u

    private var app: Context? = null
    private var endpoint: Endpoint? = null
    private val connections = HashMap<String, Connection>()
    // One at a time while connecting: the others then use the same connection.
    private val opening = Mutex()

    /** Once, before the first request: iroh asks Android for the networks and their name servers. */
    @Synchronized fun prepare(context: Context) {
        if (app != null) return
        app = context.applicationContext
    }

    private suspend fun endpoint(): Endpoint = endpoint ?: run {
        app?.let { IrohAndroid.installAndroidContext(it) }
        Endpoint.bind(EndpointOptions(preset = presetN0())).also { endpoint = it }
    }

    private suspend fun connection(node: String): Connection = opening.withLock {
        connections[node]?.takeIf { it.closeReason() == null }?.let { return it }
        connections.remove(node)?.close()
        EndpointAddr(EndpointId.fromString(node), null, emptyList()).use { to ->
            withTimeout(CONNECT_MS) { endpoint().connect(to, ALPN) }
        }.also { connections[node] = it }
    }

    private suspend fun drop(node: String, old: Connection) = opening.withLock {
        if (connections[node] === old) connections.remove(node)
        runCatching { old.close(0, ByteArray(0)) }
        Unit
    }

    /** One HTTP request to the computer with this key, and its whole answer. */
    suspend fun request(node: String, bytes: ByteArray): ByteArray {
        try {
            var c = connection(node)
            // A connection that died while the phone slept says so only now: once more, on a new
            // one. Nothing was sent yet, so nothing runs twice.
            val stream = try {
                withTimeout(CONNECT_MS) { c.openBi() }
            } catch (e: Exception) {
                if (e is CancellationException && e !is TimeoutCancellationException) throw e
                drop(node, c)
                c = connection(node)
                withTimeout(CONNECT_MS) { c.openBi() }
            }
            try {
                return withTimeout(ANSWER_MS) { exchange(stream, bytes) }
            } catch (e: Exception) {
                if (e is CancellationException && e !is TimeoutCancellationException) throw e
                drop(node, c)
                throw Api.Unsure(e)
            }
        } catch (e: TimeoutCancellationException) {
            throw IOException("no answer", e)
        } catch (e: CancellationException) {
            throw e
        } catch (e: IOException) {
            throw e
        } catch (e: Exception) {
            throw IOException(e.message ?: "not connected", e)
        } catch (e: LinkageError) {
            // A phone whose processor the library isn't built for.
            throw IOException("this phone can't connect from anywhere", e)
        }
    }

    private suspend fun exchange(stream: BiStream, bytes: ByteArray): ByteArray = stream.use {
        val send = it.send()
        val recv = it.recv()
        send.use { s ->
            recv.use { r ->
                s.writeAll(bytes)
                s.finish()
                r.readToEnd(MOST)
            }
        }
    }
}
