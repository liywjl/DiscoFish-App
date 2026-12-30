pub mod endpoint;
mod identity;
mod tunnel;

use anyhow::{Result, ensure};
use endpoint::{ClientOptions, HostOptions, Ticket};
use identity::Identity;
use iroh::{
    Endpoint, EndpointAddr, EndpointId,
    endpoint::{Connection, Incoming, IncomingAddr, RecvStream, SendStream},
};
use serde::Serialize;
use std::{
    cmp::Reverse,
    collections::{HashMap, VecDeque},
    net::IpAddr,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tokio::{
    net::{TcpListener, TcpStream},
    sync::{Mutex as AsyncMutex, oneshot},
    task::{JoinHandle, JoinSet},
    time::{timeout, timeout_at},
};

pub const ALPN: &[u8] = b"discofish/tcp/2";
pub const DEADLINE: Duration = Duration::from_secs(10);
const MAX_PENDING_HANDSHAKES: usize = 128;
const MAX_PENDING_HANDSHAKES_PER_ADDRESS: usize = 8;
const MAX_CONNECTIONS_PER_PEER: usize = 8;
// Iroh keeps about 15KB for every endpoint that finishes a handshake for a minute
// after it leaves, and a few hundred bytes for good. Endpoint ids cost nothing to
// make, so without a rate a stranger could churn handshakes until memory runs out.
// The bursts let a large party join at once.
const UNPROVEN_HANDSHAKES: Rate = Rate {
    burst: 1024.0,
    per_second: 64.0,
};
const HANDSHAKES_PER_PROVEN_ADDRESS: Rate = Rate {
    burst: 256.0,
    per_second: 16.0,
};
// An endpoint that finishes a handshake but never joins costs the host that state
// for nothing, so an address doing so repeatedly loses its handshakes for a while.
// Listeners join first time unless their ticket has been reset.
const FAILED_JOINS_PER_ADDRESS: Rate = Rate {
    burst: 8.0,
    per_second: 0.1,
};
const MAX_STREAMS: usize = 16;
const TOO_MANY_CONNECTIONS: u8 = 2;
type Connections = Arc<Mutex<HashMap<usize, Connection>>>;

// Iroh's bookkeeping for one endpoint grows with its connections, and with a few
// thousand it holds the worker for seconds, stalling every listener's audio. A
// listener needs one connection, and another for a moment while it redials.
type ConnectionsByPeer = Arc<Mutex<HashMap<EndpointId, usize>>>;
struct PeerShare {
    by_peer: ConnectionsByPeer,
    peer: EndpointId,
}
impl PeerShare {
    fn take(by_peer: &ConnectionsByPeer, peer: EndpointId) -> Option<Self> {
        let mut counts = by_peer.lock().unwrap();
        let held = counts.entry(peer).or_default();
        if *held >= MAX_CONNECTIONS_PER_PEER {
            return None;
        }
        *held += 1;
        Some(Self {
            by_peer: by_peer.clone(),
            peer,
        })
    }
}
impl Drop for PeerShare {
    fn drop(&mut self) {
        let mut counts = self.by_peer.lock().unwrap();
        if let Some(held) = counts.get_mut(&self.peer) {
            *held -= 1;
            if *held == 0 {
                counts.remove(&self.peer);
            }
        }
    }
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostStats {
    pub connected_peers: usize,
    pub direct_peers: usize,
    pub relayed_peers: usize,
}

async fn admit_peer(
    incoming: Incoming,
    handshake: HandshakeSlot,
    id: usize,
    connections: Connections,
    by_peer: ConnectionsByPeer,
    port: u16,
    secret: [u8; 32],
) {
    let mut handshake = handshake;
    let deadline = tokio::time::Instant::now() + DEADLINE;
    let finished = tokio::select! {
        finished = timeout_at(deadline, incoming) => finished,
        _ = &mut handshake.evicted => {
            handshake.taken_before_finishing();
            return;
        }
    };
    let Ok(Ok(connection)) = finished else { return };
    let Some(_share) = PeerShare::take(&by_peer, connection.remote_id()) else {
        connection.close(TOO_MANY_CONNECTIONS.into(), b"Too many connections");
        return;
    };
    let authenticated = tokio::select! {
        authenticated = timeout_at(deadline, tunnel::accept_auth(&connection, &secret)) => {
            if matches!(authenticated, Ok(Err(_))) {
                tunnel::reject_pairing(&connection);
            }
            matches!(authenticated, Ok(Ok(())))
        }
        _ = &mut handshake.evicted => false,
    };
    if !authenticated {
        handshake.failed_to_join();
        return;
    }
    drop(handshake);
    connections.lock().unwrap().insert(id, connection.clone());
    tunnel::serve(connection, port, secret).await;
    connections.lock().unwrap().remove(&id);
}
// A handshake holds its slot for up to DEADLINE, so one sender could otherwise
// take them all. Once half are taken, a direct sender must first prove it
// receives our packets, which a QUIC Retry does at a round trip's cost, and a
// proven address holds a few slots at most. Past a steady rate of new handshakes,
// every direct sender must prove its address, and a proven address gets a
// handshake budget of its own. Relayed senders are known to the relay.
// One machine can hold many addresses, so when every slot is taken a proven
// address may take the oldest slot from whoever holds more than it does,
// starting with senders that never proved an address.
// Only an address that finished a handshake, or proved itself and lost its slot
// before finishing, can fail to join, so spoofed senders can't spend someone
// else's budget.
type FailedJoins = Arc<Mutex<HashMap<IpAddr, Bucket>>>;
struct HandshakeSlots {
    pending: Arc<Mutex<PendingHandshakes>>,
    unproven: Mutex<Bucket>,
    proven_by_address: Mutex<HashMap<IpAddr, Bucket>>,
    failed_joins: FailedJoins,
}
#[derive(Clone, Copy)]
struct Rate {
    burst: f64,
    per_second: f64,
}
struct Bucket {
    rate: Rate,
    tokens: f64,
    filled_at: Instant,
}
impl Bucket {
    fn full(rate: Rate) -> Self {
        Self {
            rate,
            tokens: rate.burst,
            filled_at: Instant::now(),
        }
    }
    fn refill(&mut self) {
        let now = Instant::now();
        let earned = now.duration_since(self.filled_at).as_secs_f64() * self.rate.per_second;
        self.tokens = (self.tokens + earned).min(self.rate.burst);
        self.filled_at = now;
    }
    fn take(&mut self) -> bool {
        if !self.has_token() {
            return false;
        }
        self.tokens -= 1.0;
        true
    }
    fn has_token(&mut self) -> bool {
        self.refill();
        self.tokens >= 1.0
    }
    fn is_full(&mut self) -> bool {
        self.refill();
        self.tokens >= self.rate.burst
    }
}
enum Admission {
    ProveAddress,
    Refuse,
    Admit(HandshakeSlot),
}
// A proven direct address, or None for every sender that hasn't proved one.
type Holder = Option<IpAddr>;
#[derive(Default)]
struct PendingHandshakes {
    taken: usize,
    next_id: u64,
    by_holder: HashMap<Holder, VecDeque<(u64, oneshot::Sender<()>)>>,
}
impl PendingHandshakes {
    fn held_by(&self, holder: Holder) -> usize {
        self.by_holder.get(&holder).map_or(0, VecDeque::len)
    }
    fn take(&mut self, holder: Holder) -> (u64, oneshot::Receiver<()>) {
        let (evict, evicted) = oneshot::channel();
        let id = self.next_id;
        self.next_id += 1;
        self.taken += 1;
        self.by_holder
            .entry(holder)
            .or_default()
            .push_back((id, evict));
        (id, evicted)
    }
    fn release(&mut self, holder: Holder, id: u64) {
        let Some(held) = self.by_holder.get_mut(&holder) else {
            return;
        };
        let Some(position) = held.iter().position(|(held_id, _)| *held_id == id) else {
            return;
        };
        held.remove(position);
        self.taken -= 1;
        if held.is_empty() {
            self.by_holder.remove(&holder);
        }
    }
    fn evict_for(&mut self, newcomer: Holder) -> bool {
        let fewest_to_evict = self.held_by(newcomer) + 1;
        let busiest = self
            .by_holder
            .iter()
            .filter(|(_, held)| held.len() >= fewest_to_evict)
            .max_by_key(|(_, held)| (held.len(), Reverse(held.front().map(|(id, _)| *id))))
            .map(|(holder, _)| *holder);
        let Some(holder) = busiest else { return false };
        let held = self.by_holder.get_mut(&holder).unwrap();
        held.pop_front();
        self.taken -= 1;
        if held.is_empty() {
            self.by_holder.remove(&holder);
        }
        true
    }
}
struct HandshakeSlot {
    pending: Arc<Mutex<PendingHandshakes>>,
    holder: Holder,
    id: u64,
    evicted: oneshot::Receiver<()>,
    sender: Option<IpAddr>,
    failed_joins: FailedJoins,
}
impl HandshakeSlot {
    // A handshake that never finishes holds a connection on the host until it is
    // dropped, so strangers taking one another's slots cost memory too.
    fn taken_before_finishing(&self) {
        let proved_address = self.holder.is_some();
        if proved_address {
            self.failed_to_join();
        }
    }
    fn failed_to_join(&self) {
        let Some(ip) = self.sender else { return };
        let mut failed_joins = self.failed_joins.lock().unwrap();
        failed_joins
            .entry(ip)
            .or_insert_with(|| Bucket::full(FAILED_JOINS_PER_ADDRESS))
            .take();
    }
}
impl Drop for HandshakeSlot {
    fn drop(&mut self) {
        self.pending.lock().unwrap().release(self.holder, self.id);
    }
}
impl HandshakeSlots {
    fn new() -> Self {
        Self {
            pending: Arc::default(),
            unproven: Mutex::new(Bucket::full(UNPROVEN_HANDSHAKES)),
            proven_by_address: Mutex::default(),
            failed_joins: FailedJoins::default(),
        }
    }
    fn admit(&self, incoming: &Incoming) -> Admission {
        let direct_ip = match incoming.remote_addr() {
            IncomingAddr::Ip(address) => Some(address.ip()),
            _ => None,
        };
        if direct_ip.is_some_and(|ip| self.keeps_failing_to_join(ip)) {
            return Admission::Refuse;
        }
        let proven = incoming.remote_addr_validated();
        let mut pending = self.pending.lock().unwrap();
        let busy = pending.taken > MAX_PENDING_HANDSHAKES / 2;
        if let Some(ip) = direct_ip {
            if !proven {
                if busy || !self.take_unproven() {
                    return Admission::ProveAddress;
                }
            } else if !self.take_proven(ip) {
                return Admission::Refuse;
            }
        }
        let holder = direct_ip.filter(|_| proven);
        if holder.is_some() && pending.held_by(holder) >= MAX_PENDING_HANDSHAKES_PER_ADDRESS {
            return Admission::Refuse;
        }
        let full = pending.taken >= MAX_PENDING_HANDSHAKES;
        if full && (holder.is_none() || !pending.evict_for(holder)) {
            return Admission::Refuse;
        }
        let (id, evicted) = pending.take(holder);
        Admission::Admit(HandshakeSlot {
            pending: self.pending.clone(),
            holder,
            id,
            evicted,
            sender: direct_ip,
            failed_joins: self.failed_joins.clone(),
        })
    }
    fn keeps_failing_to_join(&self, ip: IpAddr) -> bool {
        let mut failed_joins = self.failed_joins.lock().unwrap();
        failed_joins.retain(|_, bucket| !bucket.is_full());
        failed_joins
            .get_mut(&ip)
            .is_some_and(|bucket| !bucket.has_token())
    }
    fn take_unproven(&self) -> bool {
        self.unproven.lock().unwrap().take()
    }
    // Only addresses that answered a Retry get a bucket of their own, so spoofed
    // senders can neither grow this map nor spend someone else's handshakes.
    fn take_proven(&self, ip: IpAddr) -> bool {
        let mut by_address = self.proven_by_address.lock().unwrap();
        by_address.retain(|_, bucket| !bucket.is_full());
        by_address
            .entry(ip)
            .or_insert_with(|| Bucket::full(HANDSHAKES_PER_PROVEN_ADDRESS))
            .take()
    }
}
async fn accept_peers(acceptor: Endpoint, connections: Connections, port: u16, secret: [u8; 32]) {
    let slots = HandshakeSlots::new();
    let by_peer = ConnectionsByPeer::default();
    let mut next_id: usize = 1;
    let mut peers = JoinSet::new();
    loop {
        tokio::select! {
            incoming = acceptor.accept() => {
                let Some(incoming) = incoming else { break };
                match slots.admit(&incoming) {
                    Admission::ProveAddress => {
                        let _ = incoming.retry();
                    }
                    Admission::Refuse => incoming.refuse(),
                    Admission::Admit(slot) => {
                        let connections = connections.clone();
                        let by_peer = by_peer.clone();
                        peers.spawn(admit_peer(incoming, slot, next_id, connections, by_peer, port, secret));
                        next_id += 1;
                    }
                }
            }
            _ = peers.join_next(), if !peers.is_empty() => {}
        }
    }
}

pub struct Host {
    endpoint: Endpoint,
    task: JoinHandle<()>,
    connections: Connections,
    identity: Identity,
}
impl Host {
    pub async fn start(port: u16, options: HostOptions) -> Result<Self> {
        ensure!(port != 0, "Host port must be nonzero");
        let mut identity = Identity::load(options.identity_path, options.rotate)?;
        let endpoint = endpoint::bind_host(
            options.network,
            identity.key.clone(),
            identity.udp_port,
            options.relay_url,
        )
        .await?;
        if let Some(port) = endpoint::direct_port(&endpoint) {
            identity.udp_port = port;
        }
        if let Err(error) = identity.save() {
            endpoint.close().await;
            return Err(error);
        }
        let connections = Connections::default();
        let task = tokio::spawn(accept_peers(
            endpoint.clone(),
            connections.clone(),
            port,
            identity.join_secret,
        ));
        Ok(Self {
            endpoint,
            task,
            connections,
            identity,
        })
    }
    pub fn ticket(&self) -> Result<String> {
        Ticket::encode(self.endpoint.addr(), self.identity.join_secret)
    }
    pub fn endpoint_id(&self) -> String {
        self.endpoint.id().to_string()
    }
    pub fn stats(&self) -> HostStats {
        let connections = self.connections.lock().unwrap();
        let mut stats = HostStats::default();
        for connection in connections
            .values()
            .filter(|connection| connection.close_reason().is_none())
        {
            stats.connected_peers += 1;
            let paths = connection.paths();
            if let Some(path) = paths.iter().find(|path| path.is_selected()) {
                if path.is_ip() {
                    stats.direct_peers += 1;
                }
                if path.is_relay() {
                    stats.relayed_peers += 1;
                }
            }
        }
        stats
    }
    pub async fn close(self) {
        self.task.abort();
        let _ = self.task.await;
        self.endpoint.close().await;
    }
}

#[derive(Clone)]
struct HostLink {
    connection: Arc<AsyncMutex<Connection>>,
    endpoint: Endpoint,
    address: EndpointAddr,
    secret: [u8; 32],
}
impl HostLink {
    async fn open_stream(self) -> Result<(SendStream, RecvStream)> {
        let mut cached = self.connection.lock().await;
        if cached.close_reason().is_some() {
            *cached = tunnel::dial(&self.endpoint, self.address, &self.secret).await?;
        }
        let (mut send, recv) = cached.open_bi().await?;
        drop(cached);
        tunnel::send_auth(&mut send, &self.secret).await?;
        Ok((send, recv))
    }
}
async fn forward_local_stream(tcp: TcpStream, link: HostLink) {
    if let Ok(Ok((send, recv))) = timeout(DEADLINE, link.open_stream()).await {
        let _ = tunnel::pump(tcp, send, recv).await;
    }
}
// A listener only dials the host, and Iroh keeps every handshake started toward
// an endpoint until it is accepted, so anyone else's are refused at once.
async fn forward_local_streams(listener: TcpListener, link: HostLink) {
    let mut streams = JoinSet::new();
    loop {
        tokio::select! {
            incoming = link.endpoint.accept() => {
                let Some(incoming) = incoming else { break };
                incoming.refuse();
            }
            accepted = listener.accept() => {
                let Ok((tcp, _)) = accepted else { break };
                if streams.len() >= MAX_STREAMS {
                    drop(tcp);
                    continue;
                }
                streams.spawn(forward_local_stream(tcp, link.clone()));
            }
            _ = streams.join_next(), if !streams.is_empty() => {}
        }
    }
}

pub struct Client {
    endpoint: Endpoint,
    task: JoinHandle<()>,
    pub port: u16,
}
impl Client {
    pub async fn connect(value: &str, options: ClientOptions) -> Result<Self> {
        let mut ticket = Ticket::parse(value)?;
        if options.relay_only {
            ticket.endpoint.addrs.retain(|address| address.is_relay());
        }
        let secret = identity::decode_secret(&ticket.join_secret)?;
        let endpoint = endpoint::bind(
            options.network,
            None,
            0,
            options.relay_url,
            options.relay_only,
        )
        .await?;
        let connection = match tunnel::dial(&endpoint, ticket.endpoint.clone(), &secret).await {
            Ok(connection) => connection,
            Err(error) => {
                endpoint.close().await;
                return Err(error);
            }
        };
        let listener = TcpListener::bind(("127.0.0.1", 0)).await?;
        let port = listener.local_addr()?.port();
        let task = tokio::spawn(forward_local_streams(
            listener,
            HostLink {
                connection: Arc::new(AsyncMutex::new(connection)),
                endpoint: endpoint.clone(),
                address: ticket.endpoint,
                secret,
            },
        ));
        Ok(Self {
            endpoint,
            task,
            port,
        })
    }
    pub async fn close(self) {
        self.task.abort();
        let _ = self.task.await;
        self.endpoint.close().await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use endpoint::Network;
    use iroh::endpoint::presets;
    use std::net::SocketAddr;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tokio::sync::Semaphore;

    async fn listener_endpoint() -> Endpoint {
        endpoint::bind(Network::Loopback, None, 0, None, false)
            .await
            .unwrap()
    }

    #[tokio::test]
    async fn one_endpoint_cannot_pile_up_connections() {
        let host = Host::start(9, HostOptions::default()).await.unwrap();
        let address = host.endpoint.addr();
        let secret = host.identity.join_secret;
        let holder = listener_endpoint().await;
        let mut held = Vec::new();
        for _ in 0..MAX_CONNECTIONS_PER_PEER {
            held.push(
                tunnel::dial(&holder, address.clone(), &secret)
                    .await
                    .unwrap(),
            );
        }
        assert!(
            tunnel::dial(&holder, address.clone(), &secret)
                .await
                .is_err(),
            "one endpoint opened more than {MAX_CONNECTIONS_PER_PEER} connections"
        );

        let listener = listener_endpoint().await;
        assert!(
            tunnel::dial(&listener, address.clone(), &secret)
                .await
                .is_ok()
        );

        held.pop().unwrap().close(0u32.into(), b"");
        let redialled = timeout(Duration::from_secs(5), async {
            loop {
                if tunnel::dial(&holder, address.clone(), &secret)
                    .await
                    .is_ok()
                {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
        })
        .await;
        assert!(redialled.is_ok(), "a closed connection kept its place");
        host.close().await;
    }

    // Iroh keeps state for every endpoint that finishes a handshake for a minute
    // after it leaves, and some of it for good, so a stranger without the join
    // secret, minting a new endpoint id per dial, could fill the host's memory.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn one_address_cannot_churn_through_handshakes() {
        const DIALS: usize = 3000;
        let host = Host::start(9, HostOptions::default()).await.unwrap();
        let address = host.endpoint.addr();
        let started = Instant::now();
        let mut dials = JoinSet::new();
        let gate = Arc::new(Semaphore::new(64));
        for _ in 0..DIALS {
            let permit = gate.clone().acquire_owned().await.unwrap();
            let address = address.clone();
            dials.spawn(async move {
                let stranger = endpoint::bind(Network::Loopback, None, 0, None, false)
                    .await
                    .unwrap();
                let finished = timeout(Duration::from_secs(5), stranger.connect(address, ALPN))
                    .await
                    .is_ok_and(|connected| connected.is_ok());
                stranger.close().await;
                drop(permit);
                finished
            });
        }
        let finished = dials
            .join_all()
            .await
            .into_iter()
            .filter(|done| *done)
            .count();
        let seconds = started.elapsed().as_secs_f64();
        let allowed = [UNPROVEN_HANDSHAKES, HANDSHAKES_PER_PROVEN_ADDRESS]
            .iter()
            .map(|rate| rate.burst + rate.per_second * seconds)
            .sum::<f64>();
        assert!(
            (finished as f64) <= allowed,
            "one address finished {finished} of {DIALS} handshakes in {seconds:.1}s"
        );
        host.close().await;
    }

    // Each proven address holds a few handshakes at most, but one machine can hold
    // many addresses, and a stranger needs no secret to stall a handshake.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn strangers_on_many_addresses_cannot_hold_every_handshake() {
        const ADDRESSES: u8 = 16;
        let host = Host::start(9, HostOptions::default()).await.unwrap();
        let address = host.endpoint.addr();
        let mut stalled = JoinSet::new();
        for last_octet in 2..2 + ADDRESSES {
            let bound = SocketAddr::from(([127, 0, 0, last_octet], 0));
            for _ in 0..MAX_PENDING_HANDSHAKES_PER_ADDRESS {
                let address = address.clone();
                stalled.spawn(async move {
                    let stranger = Endpoint::builder(presets::Minimal)
                        .alpns(vec![ALPN.to_vec()])
                        .clear_ip_transports()
                        .bind_addr(bound)
                        .unwrap()
                        .bind()
                        .await
                        .unwrap();
                    let connection = stranger.connect(address, ALPN).await.ok();
                    (stranger, connection)
                });
            }
        }
        let stalled = stalled.join_all().await;
        let holding = stalled.iter().filter(|(_, held)| held.is_some()).count();
        assert!(
            holding >= MAX_PENDING_HANDSHAKES,
            "strangers held only {holding}"
        );

        let listener = endpoint::bind(Network::Loopback, None, 0, None, false)
            .await
            .unwrap();
        let joined = tunnel::dial(&listener, address, &host.identity.join_secret).await;
        assert!(
            joined.is_ok(),
            "a listener could not join: {:#}",
            joined.unwrap_err()
        );
        host.close().await;
    }

    // Iroh keeps state for every endpoint that finishes a handshake, and one
    // machine can hold many addresses, each with its own handshake budget.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn strangers_on_many_addresses_cannot_churn_through_handshakes() {
        const ADDRESSES: u8 = 16;
        const DIALS_PER_ADDRESS: usize = 64;
        let host = Host::start(9, HostOptions::default()).await.unwrap();
        let address = host.endpoint.addr();
        let started = Instant::now();
        let mut strangers = JoinSet::new();
        for last_octet in 2..2 + ADDRESSES {
            let bound = SocketAddr::from(([127, 0, 0, last_octet], 0));
            let address = address.clone();
            strangers.spawn(async move {
                let mut finished = 0;
                for _ in 0..DIALS_PER_ADDRESS {
                    let stranger = Endpoint::builder(presets::Minimal)
                        .alpns(vec![ALPN.to_vec()])
                        .clear_ip_transports()
                        .bind_addr(bound)
                        .unwrap()
                        .bind()
                        .await
                        .unwrap();
                    let dialled = timeout(DEADLINE, stranger.connect(address.clone(), ALPN)).await;
                    if let Ok(Ok(connection)) = dialled {
                        finished += 1;
                        if let Ok((mut send, _recv)) = connection.open_bi().await {
                            let wrong_secret = [2u8; 33];
                            let _ = send.write_all(&wrong_secret).await;
                        }
                        let _ = timeout(DEADLINE, connection.closed()).await;
                    }
                    stranger.close().await;
                }
                finished
            });
        }
        let finished: usize = strangers.join_all().await.into_iter().sum();
        let seconds = started.elapsed().as_secs_f64();
        let allowed = f64::from(ADDRESSES)
            * (FAILED_JOINS_PER_ADDRESS.burst
                + FAILED_JOINS_PER_ADDRESS.per_second * seconds
                + 1.0);
        assert!(
            (finished as f64) <= allowed,
            "{ADDRESSES} addresses finished {finished} handshakes without joining in {seconds:.1}s"
        );
        host.close().await;
    }

    enum HalfDial {
        Dropped,
        Refused,
        Pending,
    }

    // Starts a handshake from `source` and never finishes it: a relay passes the
    // stranger's Initial and its Retry-token Initial to the host and nothing after.
    async fn dial_without_finishing(host: &EndpointAddr, source: IpAddr) -> HalfDial {
        let target = *host.ip_addrs().next().unwrap();
        let back = tokio::net::UdpSocket::bind((source, 0)).await.unwrap();
        let front = tokio::net::UdpSocket::bind(("127.0.0.1", 0)).await.unwrap();
        let relayed = EndpointAddr::from_parts(
            host.id,
            [iroh::TransportAddr::Ip(front.local_addr().unwrap())],
        );
        let relay = async {
            let (mut to_host, mut to_stranger) = ([0u8; 2048], [0u8; 2048]);
            let mut stranger = None;
            let mut passed = 0;
            loop {
                tokio::select! {
                    Ok((read, from)) = front.recv_from(&mut to_host) => {
                        stranger = Some(from);
                        if passed < 2 {
                            passed += 1;
                            let _ = back.send_to(&to_host[..read], target).await;
                        }
                    }
                    Ok(read) = back.recv(&mut to_stranger) => {
                        if let Some(stranger) = stranger {
                            let _ = front.send_to(&to_stranger[..read], stranger).await;
                        }
                    }
                }
            }
        };
        let stranger = endpoint::bind(Network::Loopback, None, 0, None, false)
            .await
            .unwrap();
        let outcome = tokio::select! {
            dialled = timeout(Duration::from_secs(2), stranger.connect(relayed, ALPN)) => match dialled {
                Err(_) => HalfDial::Pending,
                Ok(Err(error)) if format!("{error:#}").contains("refused") => HalfDial::Refused,
                Ok(_) => HalfDial::Dropped,
            },
            () = relay => unreachable!(),
        };
        let _ = timeout(Duration::from_millis(100), stranger.close()).await;
        outcome
    }

    // A handshake that never finishes costs the host a connection until it is
    // dropped, and one machine can hold many addresses. Taking one another's
    // places, such strangers could otherwise start handshakes as fast as each
    // address's handshake budget allows.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn strangers_that_never_finish_handshakes_cannot_keep_taking_places() {
        const ADDRESSES: u8 = 20;
        const DIALS_AT_ONCE_PER_ADDRESS: usize = 8;
        let host = Host::start(9, HostOptions::default()).await.unwrap();
        let address = host.endpoint.addr();
        let started = Instant::now();
        let mut strangers = JoinSet::new();
        for last_octet in 2..2 + ADDRESSES {
            let source = IpAddr::from([127, 0, 0, last_octet]);
            for _ in 0..DIALS_AT_ONCE_PER_ADDRESS {
                let address = address.clone();
                strangers.spawn(async move {
                    let mut dropped = 0;
                    while started.elapsed() < Duration::from_secs(4) {
                        match dial_without_finishing(&address, source).await {
                            HalfDial::Dropped => dropped += 1,
                            HalfDial::Refused => {
                                tokio::time::sleep(Duration::from_millis(50)).await
                            }
                            HalfDial::Pending => {}
                        }
                    }
                    dropped
                });
            }
        }
        let dropped: usize = strangers.join_all().await.into_iter().sum();
        let seconds = started.elapsed().as_secs_f64();
        // An address may already hold its pending handshakes when its budget runs out.
        let allowed = f64::from(ADDRESSES)
            * (FAILED_JOINS_PER_ADDRESS.burst
                + MAX_PENDING_HANDSHAKES_PER_ADDRESS as f64
                + FAILED_JOINS_PER_ADDRESS.per_second * seconds
                + 1.0);
        assert!(
            (dropped as f64) <= allowed,
            "{ADDRESSES} addresses had {dropped} unfinished handshakes taken over in {seconds:.1}s"
        );
        host.close().await;
    }

    // Anyone who can reach the host finishes a QUIC handshake without the join
    // secret, so nothing it sends before joining may pile up in the host's memory.
    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn strangers_cannot_make_the_host_hold_data_before_joining() {
        const STREAMS: usize = 16;
        let host = Host::start(9, HostOptions::default()).await.unwrap();
        let stranger = endpoint::bind(Network::Loopback, None, 0, None, false)
            .await
            .unwrap();
        let connection = stranger.connect(host.endpoint.addr(), ALPN).await.unwrap();
        let _withheld_secret = connection.open_bi().await.unwrap();
        let accepted = Arc::new(AtomicUsize::new(0));
        let mut writers = JoinSet::new();
        for stream in 0..2 * STREAMS {
            let (connection, accepted) = (connection.clone(), accepted.clone());
            writers.spawn(async move {
                let mut send = if stream < STREAMS {
                    connection.open_uni().await?
                } else {
                    connection.open_bi().await?.0
                };
                let chunk = [0u8; 16 * 1024];
                loop {
                    let written = send.write(&chunk).await?;
                    accepted.fetch_add(written, Ordering::Relaxed);
                }
                #[allow(unreachable_code)]
                Ok::<_, anyhow::Error>(())
            });
        }
        tokio::time::sleep(Duration::from_secs(3)).await;
        writers.abort_all();
        let accepted = accepted.load(Ordering::Relaxed);
        assert!(
            accepted < 1024 * 1024,
            "the host accepted {accepted} bytes from a stranger who never joined"
        );
        assert!(
            connection.max_datagram_size().is_none(),
            "the host buffers datagrams from a stranger who never joined"
        );
        stranger.close().await;
        host.close().await;
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_listener_refuses_handshakes_from_strangers() {
        let host = Host::start(9, HostOptions::default()).await.unwrap();
        let listener = Client::connect(&host.ticket().unwrap(), ClientOptions::default())
            .await
            .unwrap();
        let stranger = endpoint::bind(Network::Loopback, None, 0, None, false)
            .await
            .unwrap();
        let answered = timeout(
            Duration::from_secs(3),
            stranger.connect(listener.endpoint.addr(), ALPN),
        )
        .await;
        assert!(
            matches!(answered, Ok(Err(_))),
            "a stranger's handshake was left waiting on the listener"
        );
        stranger.close().await;
        listener.close().await;
        host.close().await;
    }
}
