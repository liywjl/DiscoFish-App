mod admission;
mod client;
pub mod endpoint;
mod host;
mod identity;
mod ticket;
mod tunnel;

pub use client::Client;
pub use host::{Host, HostStats};

use std::time::Duration;

pub const ALPN: &[u8] = b"discofish/tcp/2";
pub const DEADLINE: Duration = Duration::from_secs(10);
const MAX_STREAMS: usize = 16;
