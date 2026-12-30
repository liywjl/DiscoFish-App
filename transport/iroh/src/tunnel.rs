use crate::{ALPN, DEADLINE, MAX_STREAMS};
use anyhow::{Result, ensure};
use iroh::{
    Endpoint, EndpointAddr,
    endpoint::{Connection, QuicTransportConfig, RecvStream, SendStream, VarInt},
};
use subtle::ConstantTimeEq;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpStream,
    task::JoinSet,
    time::timeout,
};

const AUTH_VERSION: u8 = 2;
const AUTH_ACCEPTED: u8 = 1;
const AUTH_MESSAGE_BYTES: usize = 1 + 32;
const PAIRING_REJECTED: u8 = 1;

// Anyone who reaches the host can finish a QUIC handshake without the join
// secret, so until a peer joins it may open one stream and send only its join
// message. Joined peers get QUIC's usual allowances.
const JOINED_BIDI_STREAMS: u32 = 100;
pub fn joining_transport() -> QuicTransportConfig {
    QuicTransportConfig::builder()
        .max_concurrent_bidi_streams(1u32.into())
        .max_concurrent_uni_streams(0u32.into())
        .receive_window((AUTH_MESSAGE_BYTES as u32).into())
        .datagram_receive_buffer_size(None)
        .build()
}
fn open_to_joined(connection: &Connection) {
    connection.set_max_concurrent_bi_streams(JOINED_BIDI_STREAMS.into());
    connection.set_receive_window(VarInt::MAX);
}
pub fn reject_pairing(connection: &Connection) {
    connection.close(PAIRING_REJECTED.into(), b"Pairing rejected");
}
pub async fn send_auth(send: &mut SendStream, secret: &[u8; 32]) -> Result<()> {
    let mut message = [AUTH_VERSION; AUTH_MESSAGE_BYTES];
    message[1..].copy_from_slice(secret);
    send.write_all(&message).await?;
    Ok(())
}
async fn read_auth(recv: &mut RecvStream, secret: &[u8; 32]) -> Result<()> {
    let mut message = [0u8; AUTH_MESSAGE_BYTES];
    recv.read_exact(&mut message).await?;
    ensure!(
        message[0] == AUTH_VERSION && bool::from(message[1..].ct_eq(secret)),
        "Pairing rejected"
    );
    Ok(())
}
pub async fn accept_auth(connection: &Connection, secret: &[u8; 32]) -> Result<()> {
    let (mut send, mut recv) = connection.accept_bi().await?;
    read_auth(&mut recv, secret).await?;
    open_to_joined(connection);
    send.write_all(&[AUTH_ACCEPTED]).await?;
    send.finish()?;
    Ok(())
}
pub async fn dial(
    endpoint: &Endpoint,
    address: EndpointAddr,
    secret: &[u8; 32],
) -> Result<Connection> {
    timeout(DEADLINE, async {
        let connection = endpoint.connect(address, ALPN).await?;
        let (mut send, mut recv) = connection.open_bi().await?;
        send_auth(&mut send, secret).await?;
        send.finish()?;
        if recv.read_u8().await? != AUTH_ACCEPTED {
            reject_pairing(&connection);
            anyhow::bail!("Pairing rejected");
        }
        Ok(connection)
    })
    .await?
}
pub async fn pump(tcp: TcpStream, mut send: SendStream, mut recv: RecvStream) -> Result<()> {
    tcp.set_nodelay(true)?;
    let (mut reader, mut writer) = tcp.into_split();
    let upload = async {
        tokio::io::copy(&mut reader, &mut send).await?;
        send.finish()?;
        Ok::<_, anyhow::Error>(())
    };
    let download = async {
        tokio::io::copy(&mut recv, &mut writer).await?;
        writer.shutdown().await?;
        Ok::<_, anyhow::Error>(())
    };
    tokio::try_join!(upload, download)?;
    Ok(())
}
async fn forward_stream(send: SendStream, mut recv: RecvStream, port: u16, secret: [u8; 32]) {
    let prepared = timeout(DEADLINE, async {
        read_auth(&mut recv, &secret).await?;
        Ok::<_, anyhow::Error>(TcpStream::connect(("127.0.0.1", port)).await?)
    })
    .await;
    if let Ok(Ok(tcp)) = prepared {
        let _ = pump(tcp, send, recv).await;
    }
}
pub async fn serve(connection: Connection, port: u16, secret: [u8; 32]) {
    let mut streams = JoinSet::new();
    loop {
        tokio::select! {
            result = connection.accept_bi() => {
                let Ok((send, recv)) = result else { break };
                if streams.len() >= MAX_STREAMS {
                    drop(send);
                    drop(recv);
                    continue;
                }
                streams.spawn(forward_stream(send, recv, port, secret));
            }
            _ = streams.join_next(), if !streams.is_empty() => {}
        }
    }
}
