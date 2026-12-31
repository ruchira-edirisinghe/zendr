//! Reaching a paired computer from anywhere, without a VPN: the phone server (remote.rs) over iroh.
//!
//! iroh connects two devices by public key. They meet through a relay and then talk straight to
//! each other when their networks allow it, else on through the relay; either way it's QUIC,
//! encrypted end to end, so a relay sees only that two keys talk. This computer's key is part of
//! the pairing code, and each stream carries one HTTP request to the phone server on 127.0.0.1,
//! which asks for the pairing token as it does from everywhere else.
//!
//! The same way out: `open` gives another computer's server a port here, for its page in a browser.

use iroh::endpoint::{Connection, presets};
use iroh::{Endpoint, EndpointId, SecretKey};
use std::collections::HashMap;
use std::net::Ipv4Addr;
use std::sync::atomic::{AtomicU8, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;
use tokio::net::{TcpListener, TcpStream};

const ALPN: &[u8] = b"zendr/companion/1";
/// Requests one device may have open at a time.
const STREAMS: usize = 32;
/// Devices connected at a time.
const PEERS: usize = 64;
const CONNECT_LIMIT: Duration = Duration::from_secs(20);

const OFF: u8 = 0;
const CONNECTING: u8 = 1;
const ON: u8 = 2;
static STATE: AtomicU8 = AtomicU8::new(OFF);
/// Each start or stop is a new generation: a slower, older one gives way.
static GENERATION: AtomicU64 = AtomicU64::new(0);

fn runtime() -> &'static tokio::runtime::Runtime {
    static R: OnceLock<tokio::runtime::Runtime> = OnceLock::new();
    R.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .thread_name("zendr-anywhere")
            .enable_all()
            .build()
            .expect("a runtime for the phone connection")
    })
}

fn serving() -> &'static Mutex<Option<Endpoint>> {
    static E: OnceLock<Mutex<Option<Endpoint>>> = OnceLock::new();
    E.get_or_init(|| Mutex::new(None))
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// What a phone dials: the public half of this computer's key.
pub fn node(secret: &[u8; 32]) -> String {
    SecretKey::from_bytes(secret).public().to_string()
}

/// "off", "connecting" (no relay answers yet: offline, or still starting) or "on".
pub fn state() -> &'static str {
    match STATE.load(Ordering::Relaxed) {
        ON => "on",
        CONNECTING => "connecting",
        _ => "off",
    }
}

/// Answers devices that have this computer's key, passing them to 127.0.0.1:`port`.
pub fn start(secret: [u8; 32], port: u16) {
    stop();
    let mine = GENERATION.load(Ordering::SeqCst);
    STATE.store(CONNECTING, Ordering::Relaxed);
    runtime().spawn(async move {
        let current = || GENERATION.load(Ordering::SeqCst) == mine;
        let mut wait = Duration::from_secs(2);
        let endpoint = loop {
            if !current() {
                return;
            }
            match Endpoint::builder(presets::N0).secret_key(SecretKey::from_bytes(&secret)).alpns(vec![ALPN.to_vec()]).bind().await {
                Ok(e) => break e,
                Err(e) => {
                    tracing::warn!("anywhere: {e}");
                    tokio::time::sleep(wait).await;
                    wait = (wait * 2).min(Duration::from_secs(60));
                }
            }
        };
        if !current() {
            endpoint.close().await;
            return;
        }
        *lock(serving()) = Some(endpoint.clone());
        tokio::spawn({
            let endpoint = endpoint.clone();
            async move {
                endpoint.online().await;
                if GENERATION.load(Ordering::SeqCst) == mine {
                    STATE.store(ON, Ordering::Relaxed);
                }
            }
        });
        let peers = Arc::new(tokio::sync::Semaphore::new(PEERS));
        while let Some(incoming) = endpoint.accept().await {
            let Ok(place) = peers.clone().try_acquire_owned() else {
                incoming.refuse();
                continue;
            };
            tokio::spawn(async move {
                if let Ok(Ok(connection)) = tokio::time::timeout(CONNECT_LIMIT, incoming).await {
                    answer(connection, port).await;
                }
                drop(place);
            });
        }
    });
}

pub fn stop() {
    GENERATION.fetch_add(1, Ordering::SeqCst);
    STATE.store(OFF, Ordering::Relaxed);
    if let Some(endpoint) = lock(serving()).take() {
        runtime().spawn(async move { endpoint.close().await });
    }
}

async fn answer(connection: Connection, port: u16) {
    let streams = Arc::new(tokio::sync::Semaphore::new(STREAMS));
    while let Ok((send, recv)) = connection.accept_bi().await {
        let Ok(place) = streams.clone().acquire_owned().await else { return };
        tokio::spawn(async move {
            if let Ok(local) = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).await {
                pass(local, send, recv, End::Answers).await;
            }
            drop(place);
        });
    }
}

/// Which end of the exchange this computer is.
#[derive(Clone, Copy, PartialEq)]
enum End {
    /// The answer comes from the local connection: this is the computer being reached.
    Answers,
    /// The answer comes from the stream: a browser here is asking.
    Asks,
}

/// One request and its answer, between a stream and a local connection. The answer ends the
/// exchange, since whoever asked may keep their half open.
async fn pass(mut local: TcpStream, mut send: iroh::endpoint::SendStream, mut recv: iroh::endpoint::RecvStream, end: End) {
    use tokio::io::AsyncWriteExt;
    {
        let (mut from, mut to) = local.split();
        let out = async {
            let _ = tokio::io::copy(&mut from, &mut send).await;
            let _ = send.finish();
        };
        let inn = async {
            let _ = tokio::io::copy(&mut recv, &mut to).await;
        };
        tokio::pin!(out, inn);
        let (answer, request) = match end {
            End::Answers => (out as std::pin::Pin<&mut (dyn Future<Output = ()> + Send)>, inn as std::pin::Pin<&mut (dyn Future<Output = ()> + Send)>),
            End::Asks => (inn as _, out as _),
        };
        tokio::select! {
            () = answer => {}
            () = async { request.await; std::future::pending::<()>().await } => {}
        }
    }
    match end {
        End::Answers => drop(tokio::time::timeout(Duration::from_secs(10), send.stopped()).await),
        End::Asks => drop(local.shutdown().await),
    }
}

/// A port on this computer that leads to the phone server of the computer with key `node`.
/// Asked again, the same one. The page it serves asks for that computer's token itself.
pub fn open(node: &str) -> Result<u16, String> {
    static PORTS: OnceLock<Mutex<HashMap<EndpointId, u16>>> = OnceLock::new();
    let id: EndpointId = node.parse().map_err(|_| "that code isn't a Zendr pairing code".to_owned())?;
    let ports = PORTS.get_or_init(|| Mutex::new(HashMap::new()));
    if let Some(port) = lock(ports).get(&id) {
        return Ok(*port);
    }
    let listener = runtime().block_on(TcpListener::bind((Ipv4Addr::LOCALHOST, 0))).map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    lock(ports).insert(id, port);
    runtime().spawn(async move {
        let way = Arc::new(Way { id, open: tokio::sync::Mutex::new(None) });
        while let Ok((local, _)) = listener.accept().await {
            let way = way.clone();
            tokio::spawn(async move {
                match way.stream().await {
                    Ok((send, recv)) => pass(local, send, recv, End::Asks).await,
                    Err(e) => unreachable_page(local, &e).await,
                }
            });
        }
    });
    Ok(port)
}

/// The connection to another computer, made when it's needed and again when it drops.
struct Way {
    id: EndpointId,
    open: tokio::sync::Mutex<Option<(Endpoint, Connection)>>,
}

impl Way {
    async fn stream(&self) -> Result<(iroh::endpoint::SendStream, iroh::endpoint::RecvStream), String> {
        let mut open = self.open.lock().await;
        if let Some((_, connection)) = open.as_ref()
            && let Ok(Ok(stream)) = tokio::time::timeout(Duration::from_secs(5), connection.open_bi()).await
        {
            return Ok(stream);
        }
        let endpoint = match open.take() {
            Some((endpoint, _)) => endpoint,
            None => Endpoint::bind(presets::N0).await.map_err(|e| e.to_string())?,
        };
        let connection = tokio::time::timeout(CONNECT_LIMIT, endpoint.connect(self.id, ALPN)).await.map_err(|_| "it didn't answer".to_owned())?.map_err(|e| e.to_string())?;
        let stream = connection.open_bi().await.map_err(|e| e.to_string())?;
        *open = Some((endpoint, connection));
        Ok(stream)
    }
}

async fn unreachable_page(mut local: TcpStream, why: &str) {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    tracing::info!("anywhere: {why}");
    let mut head = [0; 2048];
    let _ = tokio::time::timeout(Duration::from_secs(2), local.read(&mut head)).await;
    let body = r#"{"error":"That computer can't be reached. Check that it's awake and online, with Zendr open."}"#;
    let _ = local.write_all(format!("HTTP/1.1 504 Gateway Timeout\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).as_bytes()).await;
    let _ = local.shutdown().await;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_key_has_one_address_and_a_bad_one_is_refused() {
        let id = node(&[7; 32]);
        assert_eq!(id, node(&[7; 32]));
        assert_ne!(id, node(&[8; 32]));
        assert!(id.parse::<EndpointId>().is_ok(), "{id}");
        assert!(open("not a key").is_err());
    }

    /// The whole way with no Tailscale and no address given, over the public relays:
    /// `cargo test -- --ignored anywhere`.
    #[test]
    #[ignore = "needs the internet"]
    fn a_request_reaches_the_other_side_by_key_alone() {
        use std::io::{Read, Write};
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = server.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for stream in server.incoming() {
                let mut s = stream.unwrap();
                let mut b = [0; 1024];
                let n = s.read(&mut b).unwrap();
                let said = String::from_utf8_lossy(&b[..n]).lines().next().unwrap_or_default().to_owned();
                write!(s, "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{said}", said.len()).unwrap();
            }
        });
        let mut secret = [0; 32];
        getrandom_for_test(&mut secret);
        start(secret, port);
        let began = std::time::Instant::now();
        while state() != "on" && began.elapsed() < Duration::from_secs(30) {
            std::thread::sleep(Duration::from_millis(100));
        }
        assert_eq!(state(), "on");
        let here = open(&node(&secret)).unwrap();
        for i in 0..5 {
            let mut c = std::net::TcpStream::connect(("127.0.0.1", here)).unwrap();
            write!(c, "GET /hello/{i} HTTP/1.1\r\nHost: x\r\n\r\n").unwrap();
            let mut text = String::new();
            c.read_to_string(&mut text).unwrap();
            assert!(text.starts_with("HTTP/1.1 200") && text.ends_with(&format!("GET /hello/{i} HTTP/1.1")), "{text}");
            eprintln!("request {i} after {:?}", began.elapsed());
        }
        stop();
        assert_eq!(state(), "off");
    }

    fn getrandom_for_test(out: &mut [u8; 32]) {
        *out = SecretKey::generate().to_bytes();
    }
}
