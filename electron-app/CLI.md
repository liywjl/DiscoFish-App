# Terminal hosting

To control the installed desktop session with CLI or MCP, see
[Command line and MCP](AUTOMATION.md). This page covers the separate source-checkout host.

Run from a source checkout with Node 24 and the pinned pnpm version.
Install dependencies using `pnpm install --frozen-lockfile`, then from the repo root:

```sh
pnpm host -- --help
pnpm host -- --list-inputs
pnpm host -- --source 123 --name 'Dance floor'
```

Replace `123` with an ID from the input list. The command builds the listener and
server locally, starts one channel without Electron, and prints browser listener
URLs. Share the LAN URL with phones on the same network. Ctrl+C stops the host.
If the capture helper disconnects, the CLI reports the error and stops; restart
the host to resume capture.
Audio apps must be running; IDs may change, so list again before another session.
On Linux, apps without an active stream can wait for audio after capture is armed.

```sh
pnpm host -- --source 123 --name 'Dance floor' --port 4567 --p2p
```

`--p2p` prints a pairing code for the mobile app. The CLI stores its P2P identity
separately in `~/.discofish-cli`; use `--config-dir PATH` to choose another location.
P2P only starts with this flag, even if a previous CLI session enabled it. Keep
the pairing code within your intended audience. It does not grant host control.

Quit the desktop host first or choose another port. CLI-owned channels cannot be
edited from a normal browser host page; host controls remain authenticated and
the CLI never prints its control token. Multi-channel presets and a command to
control an already-running desktop app are follow-up work.

## Platforms

- Linux uses the existing PipeWire helper. Install `pw-dump` and `pw-record` and
  run in an active PipeWire user session; see [Linux setup](LINUX.md).
- macOS builds the existing Swift helper, requiring Xcode command-line tools and
  macOS 13 or later. Grant the capture permissions requested by macOS. Use
  `--helper-path /path/to/AudioCapture` to select a compatible existing helper.
- Windows headless capture is unavailable because capture currently depends on
  Electron's renderer. Use the desktop app on Windows.

This command targets source checkouts. It does not install a global `discofish`
binary or change downloaded desktop installers. No server-side relay is added.

## Local verification

Run `pnpm check:desktop`, `pnpm lint` and the desktop build commands in
[CONTRIBUTING](../CONTRIBUTING.md). CLI tests exercise the real HTTP/WebSocket
server with a simulated capture helper, including source selection, host access
protection, missing sources, occupied ports and shutdown with connected listeners.

Device checks still needed: host on a real Linux PipeWire session and Mac, play
on physical phones, verify audio/permissions, and stop/restart on the same port.
Check P2P across networks separately. Passing protocol tests does not establish
audible quality or macOS permission behaviour.

On Linux, `pnpm --filter ./electron-app run test:cli` exercises the actual launcher
and CLI processes with temporary synthetic PipeWire commands. It checks source
listing, the built listener, PCM delivery, host access protection, signal
forwarding and restart on the same port. It does not capture system audio or use
the public DHT. The temporary commands and processes are cleaned up afterward.

`node electron-app/scripts/smoke-linux-capture.cjs` checks the real PipeWire tools
and production helper using an isolated temporary daemon, null sink and synthetic
tone. It verifies PCM delivery, silence and resume without using the user's audio
graph, speakers or microphone. Install `pipewire`, `pw-cli`, `pw-link`, `pw-dump`,
`pw-play` and `pw-record` first. It does not verify packaged desktop capture.
