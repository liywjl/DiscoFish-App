use crate::identity::decode_secret;
use anyhow::{Context, Result, ensure};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use iroh::EndpointAddr;
use serde::{Deserialize, Serialize};

pub const TICKET_PREFIX: &str = "discofish-iroh-v2:";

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
