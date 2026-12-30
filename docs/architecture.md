# How DiscoFish works

One computer captures sound, sorts it into channels and streams it. Every phone
plays its channel against the same clock, and that keeps the headphones together.

```mermaid
flowchart LR
    subgraph host["Your computer"]
        mac["Mac<br>Swift helper"] --> server
        linux["Linux<br>PipeWire"] --> server
        windows["Windows<br>app window"] --> server
        server["<b>Audio server</b><br>mix, timestamp, encode"] --> tunnel["Encrypted<br>tunnel"]
    end
    server ---> browser["<b>Phone browser</b><br>on the same Wi-Fi"]
    tunnel --> app["<b>Phone app</b><br>from anywhere"]

    classDef computer fill:#101c22,stroke:#00e3fd,color:#e6f2f4
    classDef phone fill:#2a1230,stroke:#ff7cf5,color:#ffeafd
    class mac,linux,windows,server,tunnel computer
    class browser,app phone
    style host fill:transparent,stroke:#6b858d
```

## Follow a sound

Paths start at [`electron-app/src`](../electron-app/src).

| Step | What happens | Where |
| --- | --- | --- |
| Capture | Each system has its own way to record an app or the whole computer. | `main/lib/capture/` |
| Hand over | The recorder sends raw sound to the server over a local WebSocket. | `main/lib/server/helper-connection.ts` |
| Mix | Inputs on the same channel become 20 ms pieces of 48 kHz stereo. | `main/lib/server/audio-router.ts`, `channelMixer.ts` |
| Timestamp | Each piece gets its place on the channel's timeline, tied to the host's clock. | `main/lib/server/timeline.ts` |
| Encode | Opus, once per channel however many people listen. Browsers without Opus get raw sound. | `main/lib/server/opus-encoder.ts` |
| Send | Each guest subscribes to one channel. A phone that falls behind misses some sound rather than slowing down the others. | `main/lib/server/listener-protocol.ts`, `timeline-fanout.ts` |
| Play | The page compares its clock with the host's, keeps 1.5 seconds of sound ready and changes speed by up to 0.5% to stay on time. | `renderer/hooks/useAudioPlayer.ts`, `renderer/lib/playback-engine.ts`, `drift-controller.ts` |

[`main/lib/server.ts`](../electron-app/src/main/lib/server.ts) puts the server
together. It doesn't depend on Electron, so the terminal host, the demo and the
tests all run the same one.

## Join from anywhere

The phone app doesn't have a player of its own:

1. The host's pairing code is its public key on a peer-to-peer network, [HyperDHT](https://github.com/holepunchto/hyperdht).
2. The app opens an encrypted tunnel to that key, in [`mobile-app/backend/bridge.mjs`](../mobile-app/backend/bridge.mjs).
3. It loads the host's own guest page through the tunnel, so app and browser guests run the same code.

[`main/lib/p2p.ts`](../electron-app/src/main/lib/p2p.ts) is the host's end of the
tunnel. [Iroh](../transport/iroh/README.md) is an optional second transport,
switched off by default.

## Who can do what

- Guests can list channels and listen. Nothing else.
- Everything under `/api/host`, such as changing channels or capturing sound,
  needs a secret made fresh at every launch. Only the app window and the recorder
  get it.
- On the same Wi-Fi, sound travels as ordinary web traffic, so use a network you trust.

[`control-auth.ts`](../electron-app/src/main/lib/server/control-auth.ts) and
[`listener-guard.ts`](../electron-app/src/main/lib/server/listener-guard.ts) hold
these rules. Please keep them in mind when you add a route.
