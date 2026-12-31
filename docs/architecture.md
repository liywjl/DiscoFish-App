# How DiscoFish works

One computer captures sound, sorts it into channels and streams it. Every phone
plays its channel against the same clock, and that keeps the headphones together.

<p align="center">
  <img src="images/architecture.svg" width="720" alt="On your computer, the Mac Swift helper, Linux PipeWire or the Windows app window records sound. The audio server mixes, timestamps and encodes it. Phone browsers on the same Wi-Fi get it directly. The phone app gets it from anywhere, through an encrypted tunnel.">
</p>

## Where things live

Everything in the desktop app is under [`electron-app/src`](../electron-app/src).

| Folder | What it holds | May use |
| --- | --- | --- |
| `renderer/guest/` | The page guests listen on | page parts, `shared/` |
| `renderer/host/` | The app window: channels, inputs, joining, settings | page parts, `shared/` |
| `renderer/ui/`, `themes/`, `support-report/`, `server-api/` | Page parts that guests and the host both use | `shared/` |
| `server/` | The audio server: channels, recorder, audio, listeners, web requests | `shared/` |
| `main/` | The desktop app and the terminal host: windows, recorders, joining from anywhere | `server/`, `shared/` |
| `shared/` | Messages and types that the pages and the server agree on | nothing else |

`pnpm check` fails if a folder uses something outside its last column, so the
guest page never picks up host code and the server never depends on Electron.

## Follow a sound

Paths start at [`electron-app/src`](../electron-app/src).

| Step | What happens | Where |
| --- | --- | --- |
| Capture | Each system has its own way to record an app or the whole computer. | `main/recorders/` |
| Hand over | The recorder sends raw sound to the server over a local WebSocket. | `server/recorder/recorder-connection.ts` |
| Mix | Inputs on the same channel become 20 ms pieces of 48 kHz stereo. | `server/audio/audio-router.ts`, `server/audio/mix/` |
| Timestamp | Each piece gets its place on the channel's timeline, tied to the host's clock. | `server/audio/timeline/timeline.ts` |
| Encode | Opus, once per channel however many people listen. Browsers without Opus get raw sound. | `server/audio/opus-encoder.ts` |
| Send | Each guest subscribes to one channel. A phone that falls behind misses some sound rather than slowing down the others. | `server/listeners/listener-protocol.ts`, `server/audio/timeline/timeline-fanout.ts` |
| Play | The page compares its clock with the host's, keeps 1.5 seconds of sound ready and changes speed by up to 0.5% to stay on time. | `renderer/guest/playback/`, starting at `useAudioPlayer.ts` |

When sound stops and comes back, either the music paused or the computer was too
busy to read it. Paused music starts again at the current time; delayed sound
carries on where it stopped. [`arrival-pace.ts`](../electron-app/src/server/audio/arrival-pace.ts)
defines how the mixer and the timeline tell the two apart.

[`server/audio-server.ts`](../electron-app/src/server/audio-server.ts) puts the server
together. It doesn't depend on Electron, so the terminal host, the demo and the
tests all run the same one.

## Join from anywhere

The phone app doesn't have a player of its own:

1. The host's pairing code is its public key on a peer-to-peer network, [HyperDHT](https://github.com/holepunchto/hyperdht).
2. The app opens an encrypted tunnel to that key, in [`mobile-app/worklet/bridge.mjs`](../mobile-app/worklet/bridge.mjs).
3. It loads the host's own guest page through the tunnel, so app and browser guests run the same code.

[`main/remote-access/p2p-host.ts`](../electron-app/src/main/remote-access/p2p-host.ts) is the host's end of the
tunnel. [Iroh](../transport/iroh/README.md) is an optional second transport,
switched off by default.

## Who can do what

- Guests can list channels and listen. Nothing else.
- Everything under `/api/host`, such as changing channels or capturing sound,
  needs a secret made fresh at every launch. Only the app window and the recorder
  get it.
- On the same Wi-Fi, sound travels as ordinary web traffic, so use a network you trust.

[`control-auth.ts`](../electron-app/src/server/http/control-auth.ts) and
[`listener-guard.ts`](../electron-app/src/server/listeners/listener-guard.ts) hold
these rules. Please keep them in mind when you add a route.
