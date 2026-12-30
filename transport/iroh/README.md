# Iroh host preview

DiscoFish can tunnel its existing web listener over Iroh 1.3.0 reliable QUIC streams. The Rust transport runs as a supervised process beside the Node/WASM audio engine.

Iroh is off by default. Existing phones keep using HyperDHT and their saved pairing codes. No mobile update is required to keep listening. Native mobile Iroh support needs a later app release; do not paste an Iroh ticket into the current phone app.

## Build and host

Use Node 24, the pinned pnpm, Rust 1.91+ and a native C/C++ toolchain:

```sh
pnpm install --frozen-lockfile
pnpm build:iroh
pnpm --filter ./electron-app run build:main
pnpm --filter ./electron-app run build:renderer
pnpm dev
```

In the App sharing tab, expand **Iroh preview**, select **Local network** or **Internet with relay fallback**, then enable it. Copy the Iroh ticket for a test client. The normal phone QR stays separate. Local network mode binds IPv4 UDP; allow the executable through the host firewall. Internet mode uses Iroh's default discovery/relay services and attempts a direct path. Route counts show the currently selected paths, not a guarantee that a connection never used a relay.

For headless capture:

```sh
pnpm host -- --list-inputs
pnpm host -- --source SOURCE_ID --iroh direct --p2p
```

`--iroh internet` enables Internet connectivity. `--p2p` retains installed-mobile pairing alongside Iroh. Linux and macOS retain the existing capture requirements in [CLI hosting](../../electron-app/CLI.md).

On another computer, build the same checkout and save the copied ticket in a private file:

```sh
pnpm listen:iroh --ticket-file /path/to/ticket.txt --network direct
```

Open the returned local URL. For Internet hosts, use `--network internet`; `--relay-only` forces the relay path for qualification. Stop the bridge with Ctrl+C. This client is a desktop/terminal bridge, not a native mobile integration.

## Identity and compatibility

The private identity file stores an endpoint key, an independent random 256-bit join secret and the UDP port. An exclusive lock prevents two hosts using it concurrently. Files are written atomically with owner-only permissions on Unix; Windows relies on the profile directory's ACLs. Restart preserves pairing; direct tickets can become stale if the host's LAN address changes, so recopy the ticket then. Reset disconnects Iroh clients and replaces its identity and capability without altering HyperDHT.

A v2 ticket contains addresses and the join secret. Treat it as permission to listen. The secret is checked on connection and stream setup; public discovery of an endpoint ID is insufficient. Host control still requires the separate per-launch control token. V1 experimental tickets are intentionally unsupported. Existing mobile pairing and listener HTTP/WebSocket formats are unchanged.

Reliable QUIC streams reuse a connection for HTTP and WebSocket requests. They still retransmit lost bytes. Deadline-aware datagrams and a smaller playback buffer are separate changes, and neither is claimed here.

## Local packaging and verification

`pnpm build:iroh` stages only the current platform/architecture. Run it before the existing local package command to bundle the sidecar. Other builds show no Iroh controls. `DISCOFISH_IROH_BINARY` can select a developer executable. No installer or mobile app is published by these commands.

```sh
cargo test --locked --release --manifest-path transport/iroh/Cargo.toml
node --test transport/iroh/bridge.test.mjs transport/iroh/migration.test.mjs transport/iroh/handshake.test.mjs
DISCOFISH_TEST_RELAY=1 node --test transport/iroh/migration.test.mjs
pnpm --filter ./electron-app run package
DISCOFISH_SMOKE_IROH=1 node electron-app/scripts/smoke-desktop.cjs electron-app/out/DiscoFish-linux-x64
node transport/iroh/capacity.mjs /absolute/path/to/baseline-checkout
```

The relay test makes one small request through the default public relay service; capacity tests use private loopback networking. Build the baseline's main process first. The 600-listener runner changes only the baseline's in-memory admission constant from 512 to 600, records that override, and uses the same six-channel/18-input generator for both transports. It alternates order, retains failures and compares combined host CPU/RSS. It does not measure audible latency or physical Wi-Fi/NAT performance.

One Rust worker is the initial default. `DISCOFISH_IROH_THREADS=1..8` permits explicit comparisons; additional workers traded higher CPU for faster delivery in the short local tuning runs. Channel, listener and aggregate Iroh connection/tunnel counts have no fixed admission cap. Host warnings appear for larger setups; capacity depends on the machine, active inputs and network. Per-peer protection remains: 16 streams per connection, 8 connections per endpoint, 128 concurrent pending handshakes (released after authentication; once all are taken, an address that proved itself takes the oldest from a sender holding more), one stream and the 33-byte join message before authentication, new handshakes past 64 a second (after a burst of 1,024) asked to prove their address, 16 a second per proven address after a burst of 256, an address refused after 8 handshakes that never join, counting proven handshakes whose place was taken (one more every ten seconds), 32 private commands, 64 KiB command lines and ten-second connection/setup deadlines. EOF or app shutdown closes owned endpoints; no detached daemon is used.

Keep both transports until mixed-version mobile, background playback, restrictive NAT, venue Wi-Fi/loss and long live-audio tests justify a default change. macOS/Windows packages and native iOS/Android Iroh have not been qualified by Linux testing.

Existing mobile apps continue on HyperDHT; new mobile transport support and its eventual retirement policy are separate releases.
