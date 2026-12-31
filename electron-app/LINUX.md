# Running on Linux

The app runs on Linux in dev and as a packaged ZIP. Audio capture uses PipeWire instead
of the macOS Swift/ScreenCaptureKit helper.

## Requirements

- Node 24 and the pnpm version pinned in the root `package.json` for development.
- **PipeWire** 0.3.52 or newer, plus the `pw-record` and `pw-dump` CLI tools. These ship in
  `pipewire-bin` (Debian/Ubuntu) or `pipewire-utils` (Fedora/Arch). If they are
  missing the app still starts, and the UI shows an "Audio Capture Unavailable"
  banner naming the missing tools.
- PulseAudio-only systems are **not** supported.

From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

## Electron's sandbox

On distros that restrict unprivileged user namespaces (Ubuntu 24.04+, including
26.04, via `kernel.apparmor_restrict_unprivileged_userns=1`), Electron falls back
to its setuid sandbox and refuses to start with:

```
The SUID sandbox helper binary was found, but is not configured correctly.
```

Fix it by giving the sandbox helper the ownership it expects:

```bash
sudo chown root:root node_modules/electron/dist/chrome-sandbox
sudo chmod 4755 node_modules/electron/dist/chrome-sandbox
```

Run these commands from the repository root. This lives in the hoisted
`node_modules`, so **re-run it after any `pnpm install`** that
reinstalls Electron. Prefer this over `--no-sandbox`, which would disable the
renderer sandbox the app relies on (`sandbox: true` in `window.ts`).

## Build a Linux ZIP

```sh
pnpm --filter ./electron-app run make:linux
```

The ZIP is written under `electron-app/out/make/zip/linux/`. Extract it and run
`DiscoFish`. On systems requiring the setuid sandbox setup above, apply it to
the extracted `chrome-sandbox` before launching. PipeWire tools must also be
installed on the destination machine. The macOS capture helper is not bundled.

## Test with a song and another device

1. Play the downloaded song in a local player or browser.
2. Create a channel in DiscoFish and select that app or **System Audio** as its input.
3. Open the channel's LAN link or QR code on another device on the same network.
4. Start listening, then pause and resume the song to check capture recovery.

If the listener cannot connect, check that the host firewall allows inbound TCP
3456 and that the network does not isolate clients. Use headphones on the listener
to avoid feeding its playback back into System Audio on the host.

## What you get

- **Per-app capture.** Running apps (Firefox, Spotify, …) are listed whether or
  not they are currently making a sound, as on macOS. Capture links directly to
  the app's PipeWire stream, so it keeps playing to your speakers — nothing is
  re-routed.
- **System Audio.** A synthetic entry that captures the default sink's monitor,
  i.e. everything you can hear at once.

## How the app list works

macOS asks ScreenCaptureKit for running applications. Linux has no equivalent:
an app that isn't playing has **no presence in the audio graph at all** — a
running-but-silent Firefox has no PipeWire client and no node. Nothing in the
audio stack knows it exists until it makes a sound.

So the list is built from running processes matched against installed `.desktop`
entries (`linux/running-apps.ts`), and a capture follows an *app* rather than a stream:

- Select a silent app and it registers immediately, then attaches as soon as it
  plays.
- When the app pauses, the recorder is torn down but the input stays selected.
- When it resumes, PipeWire gives it a **new** serial (they are never reused) and
  the capture re-attaches. `pw-record` does not exit when its target disappears,
  so a poll detects the target moving — without it, a paused-then-resumed app
  would stay silent forever.

Entries with `NoDisplay=true` are skipped, which is what keeps desktop plumbing
(portals, URI handlers, Xwayland) out of the picker.

### Icons

`Icon=` is resolved to a PNG — either an absolute path (what snaps use) or a
name looked up across the icon theme directories — and sent base64-encoded, the
same format the macOS helper uses. Resolution is cached per icon, since it can't
change while the app runs.

Only PNG is used: the renderer hardcodes a `data:image/png;base64,` prefix, so
an SVG would need rasterizing. An app that ships SVG only keeps the default
microphone glyph, as does System Audio, which isn't an app.

### Per-stream rows

When an app has more than one audio stream, each stream also gets its own row
("Firefox — Tab A"). Browsers open one stream per playing tab, so this splits by
tab. A stream row is bound to one `object.serial`, so it can't be armed ahead of
time and disappears for good when that tab stops — serials are never reused.

Streams with no matching app (a program with no `.desktop` entry, started by
something that isn't a listed app) always get a row, since they have no app row
to hide behind.

A program started from a terminal that is itself listed, such as Ptyxis,
Konsole or kitty, belongs to the terminal, as a game belongs to Steam. To share
`cmus` or a script played in a terminal, pick the terminal's row: it follows
the program from track to track, and on to the next program played in that
terminal.

The terminal's row doesn't follow two kinds of program, and stays waiting for
audio while they play:

- A player with its own `.desktop` entry, such as VLC or `mpv`, is its own app
  wherever it was started. Pick its own row.
- A program played inside `tmux`, or a `screen` session started detached,
  runs under the multiplexer's server, which isn't a child of the terminal. It
  appears as a stream row.

**Known limitation:** an app row records whichever stream matches first, so for
an app playing two tabs at once it captures only one of them — under the "Application stream" label. Mixing would mean linking every one of the app's streams into a
single capture node (`pw-link`) or summing several recorders. Use the per-stream
rows, or System Audio, until that's addressed.

## Differences from macOS

- **No per-window capture.** Window capture is a ScreenCaptureKit feature;
  PipeWire scopes audio to a stream, not a window, and nothing on a stream
  references a window. Every input in the list is an app or one of its streams.
- **Silent apps need a `.desktop` entry.** A program without one appears only
  while playing, under the listed app that started it, such as a terminal, or
  as a stream row. System Audio captures it too.
- **ZIP distribution.** Linux builds are portable ZIPs; no DEB/RPM installer is included. Downloads are published on discofishapp.com. `build:swift` skips itself on non-macOS.

## How it works

`src/main/recorders/linux/helper.ts` is the Linux counterpart to `swift-recorder.ts`. It
runs in the main process and connects to the audio server as a WebSocket client
on `/api/audio-input`, speaking the same protocol the Swift helper does, so
the server is platform-agnostic. Beside it in `src/main/recorders/linux`:

- `inputs.ts` lists what can be shared, from `running-apps.ts` and the streams
  `pipewire.ts` reads with `pw-dump`.
- `captures.ts` keeps every shared input on the stream its app is playing.
- `capture.ts` is one shared input, `stream-follower.ts` decides which of its
  app's streams to record, and `recorder.ts` runs `pw-record`.

Inputs are identified by the app's pid (system audio uses a reserved u32 max, so
the two can't collide), which is what the protocol's u32 stream id carries.

Matching a stream back to its app tries binary, then name, then pid-ancestry.
More than one signal is needed because apps report themselves inconsistently and
multi-process apps play from a child — Firefox's audio comes from a content
process, not the pid we listed — so a plain pid compare misses.

## Publishing

Build and verify the ZIP locally, then attach it as `DiscoFish-VERSION-linux-x64.zip`
to a `linux-vVERSION` GitHub release with `release-linux.json` and `SHA256SUMS`.
The manifest uses the website's `AppRelease` fields and a download URL under
`https://discofishapp.com/releases/linux/VERSION/`. Include both files in the checksum list.
[build-linux.sh](../scripts/release/README.md) creates all three files. The website reads this manifest for Linux downloads and update checks.
