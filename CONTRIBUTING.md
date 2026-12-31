# Contributing to DiscoFish

Thank you for helping. DiscoFish is a small spare-time project, so replies can
take a while.

You don't have to write code. [Bug reports](https://github.com/liywjl/DiscoFish-App/issues/new?template=bug_report.yml),
[ideas](https://github.com/liywjl/DiscoFish-App/issues/new?template=feature_request.yml)
and stories from a real party all help.

## Get it running

You need [Node 24](https://nodejs.org) and [pnpm](https://pnpm.io/installation).
Node 24 can set up pnpm for you: run `corepack enable`.

```sh
git clone https://github.com/liywjl/DiscoFish-App.git
cd DiscoFish-App
pnpm install
pnpm demo
```

Open the address it prints, pick a channel and press play.

- The demo makes up its own music and guests, so it needs no permissions or audio setup.
- Changes to `electron-app/src/renderer` appear in the page straight away.
- To try it on a phone, open the **Network** address on the same Wi-Fi.

For the real thing:

| Command | Runs | Also needs |
| --- | --- | --- |
| `pnpm dev` | The desktop app | Mac: `xcode-select --install`. Linux: [PipeWire](electron-app/LINUX.md), and on Ubuntu [one sandbox setting](electron-app/LINUX.md#electrons-sandbox). Windows: [nothing else](electron-app/WINDOWS.md) |
| `pnpm host -- --help` | A [terminal host](electron-app/CLI.md) for Mac and Linux | The same as `pnpm dev` |
| `pnpm mobile:ios` or `pnpm mobile:android` | The [phone app](mobile-app/README.md) | Xcode or Android Studio |

On a Mac, `pnpm dev` asks for permission to record audio under the name
**Electron** or **AudioCapture**.

## Pick something to do

Good first changes:

- [Draw a channel theme](electron-app/CHANNEL-THEMES.md#add-a-theme), about 20 lines.
- Write a track for the demo in [`tracks.mjs`](electron-app/scripts/demo/tracks.mjs). It reads like a
  drum machine: each character is a sixteenth note, `x` is a hit, `.` is a rest, and
  `0` to `9` then `a` to `z` count semitones up from the root note.
- Follow a setup guide on your own computer and fix whatever tripped you up.
- Take a [good first issue](https://github.com/liywjl/DiscoFish-App/labels/good%20first%20issue).

Bigger jobs we would love help with. Please open an issue first, so we can agree
the approach:

| Job | Start at |
| --- | --- |
| Keep Android playing in the background | [`mobile-app`](mobile-app/README.md#known-v1-limitations) |
| Share a single app on Windows | [`windows-recorder.ts`](electron-app/src/main/recorders/windows-recorder.ts) and [`windows-loopback-capture.ts`](electron-app/src/renderer/host/inputs/windows-loopback-capture.ts) |
| Flatpak, AppImage or `.deb` for Linux, and ARM builds | [`forge.config.ts`](electron-app/forge.config.ts) |
| Several channels from the terminal host | [`cli-host.ts`](electron-app/src/main/cli/cli-host.ts) |
| Translations, which have no support yet | [`src/renderer`](electron-app/src/renderer) |

## Find your way around

| Folder | What is inside |
| --- | --- |
| `electron-app/src/renderer/guest` | The page guests listen on (React) |
| `electron-app/src/renderer/host` | The app window (React) |
| `electron-app/src/server` | The audio server (Node) |
| `electron-app/src/main` | The desktop app, the terminal host and the recorders (Node) |
| `electron-app/swift-helper` | Sound capture on the Mac (Swift) |
| `mobile-app` | The iPhone and Android app (Expo) |
| `packages/protocol` | What every app shares: pairing codes, links, reports |
| `transport/iroh` | An optional second way to reach guests over the internet (Rust) |
| `scripts` | [Test, load and release tools](scripts/README.md) |

[How DiscoFish works](docs/architecture.md) follows a sound from your computer to
a phone. The website lives in a separate private repository.

## Check your change

GitHub doesn't run any checks for you, so run the ones that match your change
before you push:

| You changed | Run |
| --- | --- |
| Anything | `pnpm check` |
| `electron-app` | `pnpm --filter ./electron-app test` |
| `mobile-app` | `pnpm --filter ./mobile-app test` |
| `packages/protocol` | `pnpm --filter ./packages/protocol test`, then the two rows above |
| `transport/iroh` | `pnpm --filter ./transport/iroh test` |

- `pnpm check` takes a few seconds and covers four things:
  - `pnpm lint` checks style. `pnpm lint:fix` fixes most of it.
  - `pnpm knip` finds unused code. Add new scripts, routes and configs to `knip.json`.
  - `pnpm check:structure` uses [Fallow](https://fallow.tools) to stop copied blocks, import loops,
    functions with too many branches, and imports between parts of the app that should stay apart.
  - `pnpm typecheck` checks types.
- When a structure check fails, simplify the code. The exceptions in `.fallowrc.json` are
  older code waiting for a cleanup: remove them as you go, and don't add more.
- To run `pnpm check` before every push: `git config core.hooksPath scripts/git-hooks`
- To run one test: `pnpm --filter ./electron-app exec vitest run src/main/recorders/mac-recorder.test.ts`

For changes to pages or playback, also run the end-to-end tests. They start the
desktop app hidden, so quit DiscoFish first:

```sh
pnpm --filter ./electron-app run build
pnpm --filter ./electron-app exec playwright install chromium
pnpm --filter ./electron-app run test:e2e
```

- Add a file name to run one: `pnpm --filter ./electron-app run test:e2e api.spec.ts`
- `test:e2e:headed` shows the browser.
- These tests don't capture real audio. See [Mac testing](electron-app/TESTING-MAC.md).

## Open a pull request

1. Keep it to one change.
2. Fill in the template: what changed, what is left, and how to see it working.
3. For visual changes, add screenshots at desktop and phone size.

Write code the next person can read: clear names rather than comments, and plain
branches rather than nested ternaries. [AGENTS.md](AGENTS.md) has the rest, for
people and AI helpers alike.

Please follow the [code of conduct](CODE_OF_CONDUCT.md), and
[report security problems privately](SECURITY.md).

## The license of your work

There is nothing to sign and you keep the copyright to your work. By opening a
pull request you agree to share it under the same license as the code you
changed:

- [AGPL, version 3 or later](LICENSE), with the [app store exception](APP-STORE-EXCEPTION.md)
- [Apache-2.0](packages/protocol/LICENSE) for `packages/protocol`

## More guides

- Platform guides: [Mac](electron-app/TESTING-MAC.md), [Linux](electron-app/LINUX.md), [Windows](electron-app/WINDOWS.md)
- Reproducing a fault: [local verification lab](scripts/verification/README.md)
- Speed and load: [performance baseline](scripts/performance/README.md), [listener capacity](scripts/capacity/README.md)
- Controlling a running app: [command line and MCP](electron-app/AUTOMATION.md)
- Internet transport preview: [Iroh](transport/iroh/README.md)
- [Making a release](scripts/release/README.md), for maintainers
