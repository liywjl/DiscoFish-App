# Scripts

Run everything from the repo root with Node 24. Capacity and verification scripts load the desktop build, so run `pnpm --filter ./electron-app run build:main` first.

| Goal | Command | Doc |
| --- | --- | --- |
| Guest page with live reload and made-up music | `pnpm demo` | [Contributing](../CONTRIBUTING.md) |
| Local verification baseline | `pnpm verify:local` | [Verification](verification/README.md) |
| Browser playback and capacity verification | `pnpm verify:local --profile full` | [Verification](verification/README.md) |
| Open a verification dashboard | `pnpm verify:view RUN_DIRECTORY` | [Verification](verification/README.md) |
| Analyse a run with a local model | `pnpm verify:analyze RUN_DIRECTORY --model LOCAL_MODEL` | [Verification](verification/README.md) |
| Inspect support reports | `pnpm verify:import REPORT.json` | [Verification](verification/README.md) |
| Demo dashboard with invented failures | `pnpm verify:demo` | [Verification](verification/README.md) |
| One listener capacity scenario | `node scripts/capacity/cli.mjs --clients 300 --duration 120` | [Capacity](capacity/README.md) |
| 500/512-listener LAN and P2P baseline | `node scripts/performance/capacity.mjs test-results/performance` | [Performance](performance/README.md) |
| Isolate input, channel and listener costs | `node scripts/performance/bottlenecks.mjs test-results/bottlenecks/run` | [Performance](performance/README.md) |
| Find the first failing listener or channel count | `node scripts/performance/uncapped.mjs test-results/uncapped-sweep` | [Performance](performance/README.md) |
| Confirm a large run across generator processes | `node scripts/performance/sharded-capacity.mjs --clients 1200` | [Performance](performance/README.md) |
| Linux desktop startup cost | `node scripts/performance/startup.mjs /path/to/DiscoFish` | [Performance](performance/README.md) |
| Compare Iroh with HyperDHT | `node transport/iroh/capacity.mjs /path/to/baseline` | [Iroh](../transport/iroh/README.md) |
| Build and check a desktop release | `scripts/release/build-mac.sh`, `scripts/release/build-linux.sh` | [Release](release/README.md) |

Orchestrators run scenarios through `runScenario()` in `capacity/run-scenario.mjs`, which passes options to `capacity/cli.mjs` and returns its report.
