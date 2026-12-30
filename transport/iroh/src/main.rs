use anyhow::{Result, ensure};
use discofish_iroh::{
    Client, Host,
    endpoint::{ClientOptions, HostOptions},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    io::{BufRead, Write},
};
use tokio::task::JoinSet;

const MAX_COMMAND_BYTES: usize = 65536;
const COMMAND_QUEUE: usize = 32;

#[derive(Deserialize)]
#[serde(tag = "command", rename_all = "kebab-case")]
enum Command {
    Shutdown,
    #[serde(untagged)]
    Bridge(BridgeCommand),
}
#[derive(Deserialize)]
#[serde(tag = "command", rename_all = "kebab-case")]
enum BridgeCommand {
    Host {
        port: u16,
        #[serde(flatten)]
        options: HostOptions,
    },
    Client {
        ticket: String,
        #[serde(flatten)]
        options: ClientOptions,
    },
    CloseClient {
        client: usize,
    },
    Stats,
}
#[derive(Deserialize)]
struct Request {
    id: u64,
    #[serde(flatten)]
    command: Command,
}

struct State {
    host: Option<Host>,
    clients: HashMap<usize, Client>,
    next_client: usize,
}
impl State {
    async fn command(&mut self, command: BridgeCommand) -> Result<Value> {
        match command {
            BridgeCommand::Host { port, options } => {
                ensure!(self.host.is_none(), "Host already running");
                let bridge = Host::start(port, options).await?;
                let ticket = bridge.ticket()?;
                let endpoint_id = bridge.endpoint_id();
                self.host = Some(bridge);
                Ok(json!({"ticket": ticket, "endpointId": endpoint_id}))
            }
            BridgeCommand::Client { ticket, options } => {
                let bridge = Client::connect(&ticket, options).await?;
                let port = bridge.port;
                let id = self.next_client;
                self.next_client += 1;
                self.clients.insert(id, bridge);
                Ok(json!({"client": id, "port": port}))
            }
            BridgeCommand::CloseClient { client } => {
                if let Some(bridge) = self.clients.remove(&client) {
                    bridge.close().await;
                }
                Ok(json!({}))
            }
            BridgeCommand::Stats => {
                let stats = self.host.as_ref().map(Host::stats).unwrap_or_default();
                let mut response = serde_json::to_value(stats)?;
                response["clients"] = json!(self.clients.len());
                if let Some(host) = &self.host {
                    response["ticket"] = json!(host.ticket()?);
                }
                Ok(response)
            }
        }
    }
    async fn close(self) {
        let mut closing = JoinSet::new();
        for (_, bridge) in self.clients {
            closing.spawn(bridge.close());
        }
        if let Some(bridge) = self.host {
            closing.spawn(bridge.close());
        }
        while closing.join_next().await.is_some() {}
    }
}
fn main() -> Result<()> {
    let threads = std::env::var("DISCOFISH_IROH_THREADS")
        .unwrap_or_else(|_| "1".into())
        .parse::<usize>()?;
    ensure!((1..=8).contains(&threads), "Use 1 to 8 Iroh worker threads");
    tokio::runtime::Builder::new_multi_thread()
        .worker_threads(threads)
        .enable_all()
        .build()?
        .block_on(run())
}
fn read_commands(sender: tokio::sync::mpsc::Sender<Vec<u8>>) {
    let mut stdin = std::io::stdin().lock();
    let read_limit = MAX_COMMAND_BYTES as u64 + 1;
    loop {
        let mut line = Vec::new();
        let result = std::io::Read::take(&mut stdin, read_limit).read_until(b'\n', &mut line);
        match result {
            Ok(0) | Err(_) => break,
            Ok(_) if line.len() > MAX_COMMAND_BYTES => break,
            Ok(_) => {
                if sender.blocking_send(line).is_err() {
                    break;
                }
            }
        }
    }
}
async fn run() -> Result<()> {
    let (sender, mut receiver) = tokio::sync::mpsc::channel(COMMAND_QUEUE);
    std::thread::spawn(move || read_commands(sender));
    let mut state = State {
        host: None,
        clients: HashMap::new(),
        next_client: 1,
    };
    while let Some(line) = receiver.recv().await {
        let request: Request = match serde_json::from_slice(&line) {
            Ok(request) => request,
            Err(error) => {
                eprintln!("Invalid command: {error}");
                break;
            }
        };
        let Command::Bridge(command) = request.command else {
            break;
        };
        let response = match state.command(command).await {
            Ok(result) => json!({"id": request.id, "result": result}),
            Err(error) => json!({"id": request.id, "error": error.to_string()}),
        };
        println!("{response}");
        std::io::stdout().flush()?;
    }
    state.close().await;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(line: &str) -> Command {
        serde_json::from_str::<Request>(line).unwrap().command
    }

    #[test]
    fn separates_shutdown_from_bridge_commands() {
        assert!(matches!(
            parse(r#"{"id":1,"command":"shutdown"}"#),
            Command::Shutdown
        ));
        assert!(matches!(
            parse(r#"{"id":2,"command":"stats"}"#),
            Command::Bridge(BridgeCommand::Stats)
        ));
        assert!(matches!(
            parse(r#"{"id":3,"command":"close-client","client":4}"#),
            Command::Bridge(BridgeCommand::CloseClient { client: 4 })
        ));
        assert!(matches!(
            parse(r#"{"id":4,"command":"host","port":3456}"#),
            Command::Bridge(BridgeCommand::Host { port: 3456, .. })
        ));
        assert!(serde_json::from_str::<Request>(r#"{"id":5,"command":"unknown"}"#).is_err());
    }
}
