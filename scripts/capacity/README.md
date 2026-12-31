# Local listener capacity

Build the audio server, then run one scenario:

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

Run one at a time, with no builds or benchmarks competing for CPU. The test starts its own server on a temporary port. It captures and plays no real audio and leaves a running DiscoFish alone.

## What it runs

- Three channels: two with one source, one mixing two.
- Four made-up stereo sources, sent through the authenticated recorder socket.
- The host and the listeners in separate Node processes on one computer.
- With `--transport p2p`, one HyperDHT node and encrypted tunnel per listener, on a private network. This does not test discovery, NAT traversal or mobile data.

Set `DISCOFISH_HOST_CPU_PROFILE_DIR` to an empty folder to record a CPU profile of the host.

## Reading the report

It records audio received per listener, codecs, timeline gaps, arrival stalls and unexpected disconnects, plus host CPU (100% is one core), peak memory, event-loop delay and backpressure.

Byte rates leave out network overhead. `averageEncodeTimeMs` does not measure encoding, so don't use it for that.

A steady run passes when every listener gets all the audio, with no timeline gaps, bad packets or unexpected closes, and no PCM when testing Opus.

The disruption scenario pauses five PCM readers, moves up to 30 listeners to another channel and reconnects up to 30 more. Everyone else must keep playing without gaps.

A pass shows that this computer can deliver the audio. It says nothing about Wi-Fi, phones, Bluetooth, locked screens or real capture. Rehearse on site before an event.
