use crate::{ALPN, DEADLINE, tunnel};
use anyhow::{Result, ensure};
use iroh::{
    Endpoint, SecretKey,
    endpoint::{QuicTransportConfig, presets},
};
use serde::Deserialize;
use std::{
    net::{Ipv4Addr, SocketAddr},
    path::PathBuf,
};
use tokio::time::timeout;

#[derive(Clone, Copy, Default, Deserialize, PartialEq, Eq)]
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
}

#[derive(Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientOptions {
    #[serde(default)]
    pub network: Network,
    #[serde(default)]
    pub relay_only: bool,
}

pub async fn bind(
    network: Network,
    key: Option<SecretKey>,
    port: u16,
    relay_only: bool,
) -> Result<Endpoint> {
    let transport = QuicTransportConfig::default();
    bind_with(network, key, port, relay_only, transport).await
}
pub async fn bind_host(network: Network, key: SecretKey, port: u16) -> Result<Endpoint> {
    let transport = tunnel::joining_transport();
    bind_with(network, Some(key), port, false, transport).await
}
async fn bind_with(
    network: Network,
    key: Option<SecretKey>,
    port: u16,
    relay_only: bool,
    transport: QuicTransportConfig,
) -> Result<Endpoint> {
    ensure!(
        !relay_only || network == Network::Internet,
        "Relay-only requires Internet mode"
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
