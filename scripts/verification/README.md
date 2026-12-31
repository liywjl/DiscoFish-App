# Local verification lab

Runs the checks on your own computer and keeps the evidence. Use Node 24 and the pinned pnpm, then:

```sh
pnpm install --frozen-lockfile
pnpm --filter ./electron-app exec playwright install chromium
pnpm verify:local
pnpm verify:local --profile full
```

| Profile | Checks |
| --- | --- |
| `quick` (default) | `pnpm lint`, `pnpm typecheck`, desktop tests, mobile bundle and bridge, lab tests |
| `browser` | Production build, then Chromium playback at desktop and phone sizes |
| `browsers` | `browser`, plus Firefox and WebKit |
| `full` | `quick`, `browser` and three capacity runs |
| `soak` | `full`, with 20 minutes per capacity run |

`browsers` also needs `playwright install firefox webkit`. A missing browser fails the run.

- `--seed 123` repeats the simulated clock, jitter and stall faults.
- `--duration 3600` sets the length of each capacity run.
- `--list` prints the commands without running them.

One run at a time per checkout. After a forced kill, delete `test-results/verification.lock` once its process is gone.

## Results

Each run gets a folder in `test-results/verification/`, kept until you delete it:

- `summary.json`: commit, seed, commands, results, timings and what was not covered.
- `*.log`: output of each check, up to 2 MiB.
- `browser-results.json`, `browser-report/`, `browser-artifacts/`: screenshots and traces.
- `capacity-*.json`: delivery measurements.

Look at skipped counts even when a suite passes.

Logs, screenshots and traces can contain private data. Review them before sharing.

## What it does not prove

The browser lab plays made-up tones through the real server, Opus codec and browser audio, muted. Phone sizes only test layout. WebKit is not Safari ([Playwright](https://playwright.dev/docs/browsers)).

The mobile bridge tests use encrypted tunnels on a private network, under Node. No phone is involved.

Before a release you still need:

- Real phones: screen lock, Bluetooth, calls, Wi-Fi to mobile data, and skew you can hear.
- The installed app on Mac, Windows and Linux, with real capture.
- Guests on two real networks.

The end-to-end tests (`test:e2e`) are not part of any profile.

## Diagnostic snapshots

Each process keeps its latest 256 events in memory: fixed event names and numbers only, no names, addresses, codes or audio.

- Host: `GET /api/host/diagnostics` with the `x-control-token` header.
- Browser console: `window.discofishDiagnostics.snapshot()`.
- React Native debugger: `globalThis.discofishMobileDiagnostics.snapshot()`.

They reset on restart, and their clocks don't match between devices.

## Reports from users

**Report a problem** saves a JSON file of those events. Nothing is uploaded; the user attaches it to a GitHub issue, which is public.

A host report covers the host and its window. A browser guest or phone covers only itself, so ask for both.

```sh
pnpm verify:import /path/to/host-report.json /path/to/phone-report.json
```

The importer takes up to 20 files, checks their size and shape, drops unknown fields and prints what it found. Treat the contents as untrusted, not as proof of a fault.

## Investigating a failure

1. Run the profile and read `summary.json` and the failed logs. Keep the commit and seed.
2. Separate what failed from what you suspect. Never loosen a threshold to pass.
3. Reproduce it, add a test that fails, then fix it.
4. Run the targeted checks, then the profile again. After three wrong guesses, stop and write down what you know.
