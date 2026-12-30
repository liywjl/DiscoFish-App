use crate::{ALPN, DEADLINE, identity::decode_secret, tunnel};
use anyhow::{Context, Result, ensure};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use iroh::{
    Endpoint, EndpointAddr, RelayMode, RelayUrl, SecretKey,
    endpoint::{QuicTransportConfig, presets},
};
use serde::{Deserialize, Serialize};
use std::{
    net::{Ipv4Addr, SocketAddr},
    path::PathBuf,
};
use tokio::time::timeout;

pub const TICKET_PREFIX: &str = "discofish-iroh-v2:";
#[derive(Clone, Copy, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum Network {
    #[default]
    Loopback,
    Direct,
    Internet,
}

#[derive(Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostOptions {
    #[serde(default)]
    pub network: Network,
    pub identity_path: Option<PathBuf>,
    #[serde(default)]
    pub rotate: bool,
    pub relay_url: Option<RelayUrl>,
}

#[derive(Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientOptions {
    #[serde(default)]
    pub network: Network,
    #[serde(default)]
    pub relay_only: bool,
    pub relay_url: Option<RelayUrl>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Ticket {
    pub endpoint: EndpointAddr,
    pub join_secret: String,
}
impl Ticket {
    pub fn parse(value: &str) -> Result<Self> {
        ensure!(value.len() <= 8192, "Ticket exceeds 8 KiB");
        let encoded = value
            .strip_prefix(TICKET_PREFIX)
            .context("Unsupported ticket version")?;
        let ticket: Self = serde_json::from_slice(&URL_SAFE_NO_PAD.decode(encoded)?)?;
        decode_secret(&ticket.join_secret)?;
        ensure!(
            ticket.endpoint.addrs.len() <= 32,
            "Too many ticket addresses"
        );
        Ok(ticket)
    }
    pub fn encode(endpoint: EndpointAddr, join_secret: [u8; 32]) -> Result<String> {
        let ticket = Self {
            endpoint,
            join_secret: URL_SAFE_NO_PAD.encode(join_secret),
        };
        Ok(format!(
            "{TICKET_PREFIX}{}",
            URL_SAFE_NO_PAD.encode(serde_json::to_vec(&ticket)?)
        ))
    }
}

pub async fn bind(
    network: Network,
    key: Option<SecretKey>,
    port: u16,
    relay: Option<RelayUrl>,
    relay_only: bool,
) -> Result<Endpoint> {
    let transport = QuicTransportConfig::default();
    bind_with(network, key, port, relay, relay_only, transport).await
}
pub async fn bind_host(
    network: Network,
    key: SecretKey,
    port: u16,
    relay: Option<RelayUrl>,
) -> Result<Endpoint> {
    let transport = tunnel::joining_transport();
    bind_with(network, Some(key), port, relay, false, transport).await
}
async fn bind_with(
    network: Network,
    key: Option<SecretKey>,
    port: u16,
    relay: Option<RelayUrl>,
    relay_only: bool,
    transport: QuicTransportConfig,
) -> Result<Endpoint> {
    ensure!(
        !relay_only || network == Network::Internet,
        "Relay-only requires Internet mode"
    );
    ensure!(
        relay.is_none() || network == Network::Internet,
        "Custom relay requires Internet mode"
    );
    let mut builder = match network {
        Network::Internet => Endpoint::builder(presets::N0),
        _ => Endpoint::builder(presets::Minimal),
    }
    .alpns(vec![ALPN.to_vec()])
    .transport_config(transport);
    if let Some(key) = key {
        builder = builder.secret_key(key);
    }
    if let Some(relay) = relay {
        builder = builder.relay_mode(RelayMode::Custom(vec![relay].into_iter().collect()));
    }
    if relay_only {
        builder = builder.clear_ip_transports();
    } else {
        let ip = if network == Network::Loopback {
            Ipv4Addr::LOCALHOST
        } else {
            Ipv4Addr::UNSPECIFIED
        };
        builder = builder
            .clear_ip_transports()
            .bind_addr(SocketAddr::from((ip, port)))?;
    }
    let endpoint = builder.bind().await?;
    if network == Network::Internet && timeout(DEADLINE, endpoint.online()).await.is_err() {
        endpoint.close().await;
        anyhow::bail!("No relay became available within the startup deadline");
    }
    Ok(endpoint)
}

pub fn direct_port(endpoint: &Endpoint) -> Option<u16> {
    endpoint
        .bound_sockets()
        .iter()
        .find(|socket| socket.is_ipv4())
        .map(|socket| socket.port())
}
