# Local performance baseline

Runs the [capacity test](../capacity/README.md) in four fixed scenarios, one after another:

```sh
pnpm install --frozen-lockfile
pnpm --filter ./electron-app run build:main
node scripts/performance/capacity.mjs test-results/performance
```

- 500 LAN listeners.
- 512 encrypted HyperDHT listeners.
- 512 listeners with channel changes, reconnects and five paused readers.
- 500 P2P listeners for 180 seconds.

It keeps each report and a `summary.json`, and exits nonzero if any scenario fails. Stop other builds and benchmarks first.

Reports include the time from packet timestamp to arrival, recovery time after a new subscription, host startup and listener join time. Arrival time leaves out capture, decoding and the 1.5-second playback buffer.

On Linux, CPU and memory include the host's child processes but not the load generator. CPU is a percentage of one core. Peak memory is the highest one-second sample and counts shared pages twice. Other systems report the Node host only.

## Compare two builds

Pass a JSON file as the second argument. Each entry names a checkout:

```json
[
  { "name": "baseline", "root": "/absolute/path/to/reference" },
  { "name": "candidate", "root": "/absolute/path/to/experiment", "env": {} }
]
```

The order alternates between scenarios. `DISCOFISH_HOST_BUILD_ROOT` in `env` loads another `dist/main`. `"peerTransport": "iroh"` replaces P2P for that entry and skips its LAN case.

One run per scenario shows only what happened in that run.
