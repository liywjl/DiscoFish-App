use crate::{
    admission::accept_peers,
    endpoint::{self, HostOptions},
    identity::Identity,
    ticket::Ticket,
};
use anyhow::{Result, ensure};
use iroh::{Endpoint, endpoint::Connection};
use serde::Serialize;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};
use tokio::task::JoinHandle;

pub(crate) type Connections = Arc<Mutex<HashMap<usize, Connection>>>;

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostStats {
    pub connected_peers: usize,
    pub direct_peers: usize,
    pub relayed_peers: usize,
}

pub struct Host {
    pub(crate) endpoint: Endpoint,
    task: JoinHandle<()>,
    connections: Connections,
    pub(crate) identity: Identity,
}
impl Host {
    pub async fn start(port: u16, options: HostOptions) -> Result<Self> {
        ensure!(port != 0, "Host port must be nonzero");
        let mut identity = Identity::load(options.identity_path, options.rotate)?;
        let endpoint =
            endpoint::bind_host(options.network, identity.key.clone(), identity.udp_port).await?;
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
