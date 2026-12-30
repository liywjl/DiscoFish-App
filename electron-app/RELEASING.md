# Local release verification

Build and verify locally; pushing a PR does not publish downloads.

The scripts in [scripts/release](../scripts/release/README.md) run the steps
below for macOS and Linux.

From the repository root, with Node 24 and the pinned pnpm:

```sh
pnpm install --frozen-lockfile
pnpm lint
pnpm check:desktop
pnpm --filter ./electron-app exec tsc --noEmit
pnpm --filter ./electron-app run build
pnpm --filter ./electron-app run test:cli
```

`test:cli` uses synthetic PipeWire subprocess fixtures on Linux. It verifies the
actual CLI launcher and shutdown, but does not establish native audio capture.
Windows terminal capture still requires the desktop app.

On Linux, `node electron-app/scripts/smoke-linux-capture.cjs` exercises real
PipeWire tools in a private daemon using a generated tone, silence and resume.
It never connects to the user's audio graph or captures hardware devices.

## Linux x64

```sh
pnpm --filter ./electron-app run make:linux
node electron-app/scripts/verify-desktop-package.cjs electron-app/out/DiscoFish-linux-x64 linux x64
pnpm --filter ./electron-app run test:packaged out/DiscoFish-linux-x64
```

Install PipeWire tools. If the setuid sandbox is required, apply the ownership
setup in [LINUX.md](LINUX.md) to the extracted package's `chrome-sandbox`.
On a machine without a display, prefix the smoke command with `xvfb-run -a`.
The sandbox remains enabled by default.
Packaged smoke saves host, listener, mobile/desktop colour display and paused
screenshots. It sends a synthetic tone through the authenticated helper input
and verifies playback scheduling, channel switching and pause/resume. Output is
muted; physical capture, audible playback and phone behaviour require device tests.

## Windows x64

```powershell
pnpm --filter ./electron-app run make:windows
node electron-app/scripts/verify-desktop-package.cjs electron-app/out/DiscoFish-win32-x64 win32 x64
pnpm --filter ./electron-app run test:packaged out/DiscoFish-win32-x64
```

Then install the generated Setup executable, launch its shortcut, and run the
same smoke against the installed executable. Repeat with the extracted ZIP.
Verify System Audio with a song, a second device, pause/resume, and restart.
[WINDOWS.md](WINDOWS.md) also provides the development loopback verifier.

Linux cross-building requires Wine and Mono. With electron-winstaller 5.4.4,
Squirrel-Mono expects legacy 7-Zip filenames that are absent from its vendor
directory. If it reports `ShellExecuteEx failed: File not found`, run from the
repository root before retrying:

```sh
cp node_modules/electron-winstaller/vendor/7z-x64.exe node_modules/electron-winstaller/vendor/7z.exe
cp node_modules/electron-winstaller/vendor/7z-x64.dll node_modules/electron-winstaller/vendor/7z.dll
```

These are local aliases of the shipped x64 compression tool. Reinstallation
removes them. An installer built under Wine still needs native installation,
graphics, firewall and loopback checks. Current Windows installers are unsigned.

## macOS arm64 and Intel

Run on a Mac with Xcode. Packaging on Linux fails before using a stale helper.

```sh
pnpm --filter ./electron-app exec electron-forge make --platform=darwin --arch=arm64
node electron-app/scripts/verify-mac-architecture.cjs electron-app/out/DiscoFish-darwin-arm64/DiscoFish.app arm64
pnpm --filter ./electron-app run test:packaged out/DiscoFish-darwin-arm64/DiscoFish.app
pnpm --filter ./electron-app run make:mac:intel
node electron-app/scripts/verify-mac-architecture.cjs electron-app/out/DiscoFish-darwin-x64/DiscoFish.app x64
pnpm --filter ./electron-app run test:packaged out/DiscoFish-darwin-x64/DiscoFish.app
```

Run `smoke-mac.cjs` for the packaged Swift helper handshake. Follow
[TESTING-MAC.md](TESTING-MAC.md) for signing, notarization, Gatekeeper, permissions
and actual capture. Repeat the installed-app flow on each architecture;
Rosetta startup does not establish native Intel capture.

## Candidate evidence

The packaged smoke runs outside the checkout with temporary settings and
checks renderer startup, preload authentication, version metadata, protected
host routes, channel edits, and listener colour mode. Logs, screenshots and
results are under `electron-app/test-results/`. It does not play or assess audio.

Keep archives, installer, SHA-256 checksums, source revision and test results
together. On Linux/macOS, hash the selected files with `sha256sum`/`shasum -a 256`;
on Windows use `Get-FileHash -Algorithm SHA256`. Do not reuse a stable version
number for different bytes. After merging or changing source, rebuild and
reverify the final artifacts.

Before publishing, dogfood on physical iPhone and Android devices: LAN and P2P,
channel switching, fullscreen colour, wake lock, Bluetooth, screen lock,
reconnect and 20–30 minutes of playback. Compare two phones for audible skew.
Run load tests sequentially using [capacity commands](../scripts/capacity/README.md).

Publishing is a separate maintainer step; do not upload these candidates as
stable downloads automatically.
