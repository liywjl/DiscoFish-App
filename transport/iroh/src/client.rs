use crate::{
    DEADLINE, MAX_STREAMS,
    endpoint::{self, ClientOptions},
    identity,
    ticket::Ticket,
    tunnel,
};
use anyhow::Result;
use iroh::{
    Endpoint, EndpointAddr,
    endpoint::{Connection, RecvStream, SendStream},
};
use std::sync::Arc;
use tokio::{
    net::{TcpListener, TcpStream},
    sync::Mutex as AsyncMutex,
    task::{JoinHandle, JoinSet},
    time::timeout,
};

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
        let endpoint = endpoint::bind(options.network, None, 0, options.relay_only).await?;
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
    use crate::{
        ALPN, Host,
        endpoint::{HostOptions, Network},
    };
    use std::time::Duration;

    #[tokio::test(flavor = "multi_thread", worker_threads = 4)]
    async fn a_listener_refuses_handshakes_from_strangers() {
        let host = Host::start(9, HostOptions::default()).await.unwrap();
        let listener = Client::connect(&host.ticket().unwrap(), ClientOptions::default())
            .await
            .unwrap();
        let stranger = endpoint::bind(Network::Loopback, None, 0, false)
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
