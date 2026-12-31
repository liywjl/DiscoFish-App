use crate::{DEADLINE, host::Connections, tunnel};
use iroh::{
    Endpoint, EndpointId,
    endpoint::{Incoming, IncomingAddr},
};
use std::{
    cmp::Reverse,
    collections::{HashMap, VecDeque},
    net::IpAddr,
    sync::{Arc, Mutex},
    time::Instant,
};
use tokio::{sync::oneshot, task::JoinSet, time::timeout_at};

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
const TOO_MANY_CONNECTIONS: u8 = 2;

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
pub(crate) async fn accept_peers(
    acceptor: Endpoint,
    connections: Connections,
    port: u16,
    secret: [u8; 32],
) {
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

#[cfg(test)]
mod tests;
