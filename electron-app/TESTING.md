# Desktop tests

Use Node 24. From the repository root, `pnpm check:desktop` runs lint and unit
tests. See [local checks](../CONTRIBUTING.md) for setup and build commands.

For browser E2E, quit other DiscoFish instances, then run from `electron-app`:

```sh
pnpm exec playwright install chromium
pnpm test:e2e
```

Playwright starts the development app, waits for Vite on port 5173 and the audio
server on port 3456, and runs API, WebSocket and UI tests. It can reuse an existing
development server. Configuration is in `playwright.config.ts`.

The app stays hidden while tests run. To do the same yourself, start it with
`pnpm dev -- -- --in-background`.

For a specific test or interactive debugging:

```sh
pnpm exec playwright test e2e/tests/api.spec.ts
pnpm test:e2e:headed
pnpm exec playwright test --ui
```

Browser tests do not validate native audio capture. See [Mac testing](TESTING-MAC.md)
for packaged startup and capture checks.

# Channel colours

In the advanced host view, choose a channel colour beside its name. In the
listener, select a channel and tap **Show my channel colour**. The display keeps
channel switching, play/pause, status, resync and an exit control available.

Native fullscreen and keeping the screen awake depend on browser/WebView support;
the colour display still fills the viewport when those APIs are unavailable.
Check real iOS/Android browser and app listeners: switch channels, change a colour
on the host, pause/resume, background/return, remove the active channel and exit.
Confirm audio continues across entry/exit. Local browser tests do not establish
physical-device fullscreen, wake lock or audible playback.
