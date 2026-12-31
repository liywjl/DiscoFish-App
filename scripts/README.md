# Scripts

Run everything from the repo root with Node 24. Capacity and verification scripts load the desktop build, so run `pnpm --filter ./electron-app run build:main` first.

| Goal | Command | Doc |
| --- | --- | --- |
| Guest page with live reload and made-up music | `pnpm demo` | [Contributing](../CONTRIBUTING.md) |
| Local verification baseline | `pnpm verify:local` | [Verification](verification/README.md) |
| Browser playback and capacity verification | `pnpm verify:local --profile full` | [Verification](verification/README.md) |
| Inspect support reports | `pnpm verify:import REPORT.json` | [Verification](verification/README.md) |
| One listener capacity scenario | `node scripts/capacity/cli.mjs --clients 300 --duration 120` | [Capacity](capacity/README.md) |
| 500/512-listener LAN and P2P baseline | `node scripts/performance/capacity.mjs test-results/performance` | [Performance](performance/README.md) |
| Build and check a desktop release | `scripts/release/build-mac.sh`, `scripts/release/build-linux.sh` | [Release](release/README.md) |
