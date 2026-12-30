# Local listener capacity

Build the production audio server, then run the standalone harness:

```sh
pnpm --filter ./electron-app run build:main
mkdir -p test-results/capacity
node scripts/capacity/cli.mjs --clients 300 --duration 120 --transport p2p --report test-results/capacity/p2p-300.json
node scripts/capacity/cli.mjs --clients 500 --duration 180 --transport p2p --report test-results/capacity/p2p-500.json
node scripts/capacity/cli.mjs --clients 300 --duration 120 --report test-results/capacity/300-opus.json
node scripts/capacity/cli.mjs --clients 500 --duration 180 --report test-results/capacity/500-opus.json
node scripts/capacity/cli.mjs --clients 300 --duration 90 --scenario disruption --report test-results/capacity/disruption.json
node scripts/capacity/cli.mjs --clients 30 --duration 30 --codec pcm --report test-results/capacity/pcm.json
```

Run scenarios sequentially, without builds or other benchmarks competing for CPU. The harness starts an isolated server on a temporary port and shuts it down afterward. It does not capture or play real audio and does not touch a running DiscoFish instance. Reports under `test-results` are ignored by Git.

Two channels receive single sources and a third mixes two sources. Four synthetic stereo sources enter through the normal authenticated capture-helper socket. The host and listener generator run in separate Node processes on the same computer. Every listener requests one channel, normally with Opus. Source packets contain continuous tones with harmonics and low-level noise.

The report records per-listener audio duration, actual codecs, timeline discontinuities, arrival stalls and unexpected disconnects. Host measurements include process CPU (100% means one logical core), peak resident memory, event-loop delay, source scheduling delay and backpressure counters. Host memory excludes Electron, native capture and music applications. Byte rates include DiscoFish framing, but exclude TCP/IP, Ethernet/Wi-Fi, TLS and P2P overhead. The server's existing `averageEncodeTimeMs` counter does not measure actual encoding and must not be used as evidence of encoding cost.

With `--transport p2p`, each listener has its own HyperDHT node and encrypted tunnel through the production P2P manager. A private loopback DHT isolates the load from the public discovery network. The final peer count must match the requested listener count. This exercises encryption and connection fan-out, but not Internet discovery, NAT traversal or cellular connectivity.

The disruption scenario pauses five PCM readers after two seconds, switches up to 30 other listeners at 30% of the run, and reconnects up to 30 more at 50%. PCM intentionally fills slow-reader queues quickly. Paused listeners are reported separately; healthy listeners must continue without timeline gaps or unexpected disconnects. Each accepted subscription is counted to verify the planned changes completed. Healthy listeners must receive at least the requested duration minus one second for intentional transitions.

A passing steady run requires every listener to receive the full requested audio duration, no timeline gaps, no invalid packets or unexpected closures, and no PCM fallback when testing Opus. Inspect arrival gaps and host scheduling delay separately: a pass does not establish audible playback quality. The harness does not decode 300–500 simultaneous streams; real Opus decoding is checked by the listener decoder integration tests.

These tests establish local server delivery only. They do not establish physical Wi-Fi capacity, phone playback/decoding, Bluetooth alignment, background/locked-phone behavior, native capture reliability, HTTPS, public-network P2P connectivity or Internet bandwidth. Before an event, repeat testing through the intended network with representative phones and perform an on-site rehearsal.
