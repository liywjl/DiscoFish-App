# Local performance baseline

The baseline runner measures the host built in this checkout. Use Node 24 and the pinned pnpm. Build the existing host, then run the sequential suite:

```sh
pnpm install --frozen-lockfile
pnpm --filter ./electron-app run build:main
node --test scripts/capacity/process-tree.test.mjs
node scripts/performance/capacity.mjs test-results/performance
```

The suite covers 500 LAN listeners, 512 encrypted HyperDHT listeners, 512 listeners with channel changes/reconnects/five paused readers, and a 180-second 500-listener P2P run. It retains full per-client JSON, a summary, failed assertions and a nonzero exit when a scenario fails. Stop competing builds and benchmarks first. This is synthetic loopback capacity, not venue or audible-playback qualification.

The host is a separate process. Reports include packet timestamp-to-receive delay, subscription-to-first-audio recovery, host readiness and listener-join time. Delivery excludes capture, decoding and the existing 1.5-second playback buffer. Disrupted healthy listeners must receive at least duration minus one second of audio; steady listeners get a 50 ms allowance. No thresholds are relaxed for an experiment.

Linux process-tree accounting includes the Node host and live descendants, excluding the load generator. CPU is percent of one core; peak RSS is the maximum one-second sample of summed resident memory and double-counts shared pages. CPU accounting assumes descendants stay alive during measurement. Non-Linux tree metrics are null. Node-only metrics remain available separately.

`DISCOFISH_HOST_BUILD_ROOT=/absolute/path/to/reference/electron-app/dist/main` makes the harness load an independently built reference. The suite clears inherited processor/build overrides; specify them per candidate in a JSON array if comparing checkouts:

```json
[
  { "name": "baseline", "root": "/absolute/path/to/reference" },
  { "name": "candidate", "root": "/absolute/path/to/experiment", "env": {} }
]
```

Pass that file as the suite's second argument. It alternates candidate order between scenarios. An optional `peerTransport` replaces P2P for that candidate and skips its LAN case. Each candidate runs its own `scripts/capacity/cli.mjs`, or `scripts/capacity-test.cjs` in checkouts that predate it. One run per scenario is evidence for that run, not a confidence interval.

## Desktop startup

Package the reference locally (`pnpm --filter ./electron-app run package`). On Linux with X11, a window manager and `xdotool`:

```sh
node scripts/performance/startup.mjs /absolute/path/to/DiscoFish \
  > test-results/startup.json
```

Three launches use fresh profiles and warm filesystem caches. Report HTTP readiness, mapped-window time and idle process-tree samples separately. Mapped windows are not proof of usable controls. PSS is null when sandboxed processes cannot be read; retain the sandbox. GPU memory, compositor cost and power consumption are outside this measurement. Software-rendered Xvfb needs a window manager too.

## Capacity beyond the admission limits

Normal builds now admit channels and listeners without a fixed count limit, with warnings in the host UI.

```sh
pnpm --filter ./electron-app run build:main
pnpm build:iroh
export DISCOFISH_IROH_BINARY="$PWD/electron-app/resources/iroh/linux-x64/discofish-iroh"
node scripts/performance/uncapped.mjs test-results/uncapped-sweep
node scripts/performance/sharded-capacity.mjs \
  --transport iroh --clients 1200 --channels 6 --duration 60 --host-workers 2 \
  --directory test-results/uncapped-confirmation
```

Adjust the executable platform directory for macOS or Windows. Per-peer stream bounds, authentication, command size bounds and setup timeouts remain. `--admission unlimited` is retained for reference builds that still have a WebSocket guard; it has no effect on the current host. Channels are injected directly into the fixture state.

The first command runs sequential 15-second probes and stops each dimension at its first failure. It records failures as results; inspect `sweep-summary.json`. The confirmation runner uses one shared host and up to 600 listeners per generator process. It waits for every shard before streaming, combines latency histograms and counts host costs once. A failed confirmation exits nonzero. `local` tests direct WebSockets; `p2p` tests the existing HyperDHT path. All sources are stereo 48 kHz with three independent inputs per channel; every listener selects one channel.

Use a fresh output directory for each run. Stop competing builds and load tests. Read minimum delivered audio, source cadence, host/generator CPU and arrival gaps alongside percentiles: quick delivery of incomplete audio is still a failure. Passing a short probe does not establish sustained venue capacity.

## Separate the bottlenecks

`node scripts/performance/bottlenecks.mjs test-results/bottlenecks/run` varies one dimension at a time using direct WebSockets: independent inputs, shared-input active channels, empty channels, and listeners. Set `DISCOFISH_HOST_BUILD_ROOT` to a preserved reference build when comparing. `--source-mode shared` sends the same distinct inputs to every active channel; `--idle-channels 94` adds empty channels without new sources, encoders or listeners.

For a Node CPU profile, create an empty directory and set `DISCOFISH_HOST_CPU_PROFILE_DIR` when invoking `scripts/capacity/cli.mjs`. Only the audio host is profiled. The profile includes setup, synthetic capture injection and teardown; do not compare its instrumented CPU directly with ordinary load runs. These controls separate server costs, not desktop rendering or physical capture costs.

`--idle-listeners 500` adds unsubscribed local sockets. The bottleneck suite returns nonzero if any case fails.
