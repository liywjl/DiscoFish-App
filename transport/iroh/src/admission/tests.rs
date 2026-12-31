use super::*;
use crate::{
    ALPN, Host,
    endpoint::{self, HostOptions, Network},
};
use iroh::{EndpointAddr, endpoint::presets};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::{net::SocketAddr, time::Duration};
use tokio::{sync::Semaphore, time::timeout};

async fn listener_endpoint() -> Endpoint {
    endpoint::bind(Network::Loopback, None, 0, false)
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
            let stranger = endpoint::bind(Network::Loopback, None, 0, false)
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

    let listener = endpoint::bind(Network::Loopback, None, 0, false)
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
        * (FAILED_JOINS_PER_ADDRESS.burst + FAILED_JOINS_PER_ADDRESS.per_second * seconds + 1.0);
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
    let stranger = endpoint::bind(Network::Loopback, None, 0, false)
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
                        HalfDial::Refused => tokio::time::sleep(Duration::from_millis(50)).await,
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
    let stranger = endpoint::bind(Network::Loopback, None, 0, false)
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
