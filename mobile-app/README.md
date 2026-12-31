# DiscoFish Mobile

iOS/Android listener for DiscoFish. Joins a host over the Holepunch DHT
(<https://docs.pears.com>) using a pairing code — no server, no same-Wi-Fi
requirement; works on 4G/5G.

The app is licensed like the rest of DiscoFish, under the
[AGPL](../LICENSE). It started from Holepunch's
[bare-expo](https://github.com/holepunchto/bare-expo) template, whose Apache-2.0
license and notice are in [`third-party/bare-expo`](third-party/bare-expo).

## How it works

```
React Native UI (app/index.tsx)
  └─ Bare worklet (worklet/worklet.mjs, runs hyperdht natively on the phone)
       └─ TCP bridge on 127.0.0.1:<port>  ⇄  encrypted DHT tunnel  ⇄  host's DiscoFish
  └─ WebView → http://127.0.0.1:<port>/
```

The WebView loads the host's own listener page through the tunnel, so all the
existing playback code (WebAudio scheduling, Opus decoding, drift correction)
is reused unchanged from `electron-app/src/renderer`.

Animated channel themes are off by default. With themes off, channel rows keep
their coloured edge and hide the artwork square. The host enables themes for all
listeners in the desktop app’s **User settings → Animated listener themes**.
Changes apply immediately and the desktop app remembers the choice after restart.
The background follows the selected channel theme, and its creature population
follows the host's live listener count. Artwork is capped at 10, 20 or 30 creatures
according to available space; the displayed listener count is not capped.
The artwork and setting ship with the host; no mobile rebuild is needed.

- `worklet/bridge.mjs` — runtime-agnostic bridge core (`net` is injected:
  `bare-tcp` on the phone, `node:net` in tests). Mirrors the desktop joiner in
  `electron-app/src/main/remote-access/p2p-host.ts`.
- `worklet/worklet.mjs` — Bare worklet entry; reports the bridge port back to
  the UI over `bare-rpc`.
- `worklet/messages.mjs` — worklet → UI command ids with their encoders and
  validating parsers, shared by the worklet and the UI.
- `app/index.tsx` — picks the pairing form, QR scanner or listening WebView
  screen (`components/`) from the connection state kept by `hooks/`.
- `app/pair.tsx` — the `/pair` route the `discofish://pair?code=…` deep link
  resolves to; forwards the code to `index`. Without it expo-router renders
  "Unmatched Route" and the link silently fails.

The worklet is bundled by `bare-pack` into `worklet/worklet.bundle.mjs` (gitignored);
the `preios`/`preandroid`/`prestart` scripts regenerate it automatically.

`postinstall` generates native addons before CocoaPods runs. EAS's iOS
`eas-build-post-install` hook runs after CocoaPods, so it only verifies the
embed configuration. Moving addon generation there produces a build that
crashes when pairing. Verify an extracted IPA before submission with
`node scripts/verify-ios-addons.mjs /path/to/Payload/DiscoFish.app`.

## Assets

`assets/images/{icon,adaptive-icon,splash}.png` are derived from the brand mark
in `electron-app/resources/logo.png` — the same artwork the desktop app uses, so
the two stay recognisably one product. The desktop logo is a rounded tile with
the wave mark inside; mobile drops the tile (the OS applies its own mask) and
lays the waves on `#020617`, the app's own background colour. `icon.png` is
deliberately opaque — iOS rejects app icons with an alpha channel.

If the brand mark changes, regenerate these from `logo.png` rather than editing
them by hand, and re-run `expo prebuild` so the native icon sets pick it up.

## Development (macOS)

```sh
pnpm install

# iOS — needs Xcode + an installed simulator
pnpm run ios

# Android — needs Android Studio (SDK >= 29 + NDK), JDK, Gradle
pnpm run android
```

`expo run:ios` generates the native project (`ios/`, gitignored) on first run.
For a physical iPhone, open `ios/DiscoFish.xcworkspace` in Xcode once to pick
your signing team, or run `npx expo run:ios --device`.

To test: on the desktop app, find "Listen on your phone" (Simple view or the
Advanced sidebar) and select **App**. Its single QR encodes
`https://discofishapp.com/app#code=<code>`. The in-app scanner pairs directly;
the phone camera opens a page to join or install. After installing, return to
that page and tap **Open Discofish and join**. Pasting the code or link also
works. Older `discofish://pair?code=<code>` links remain supported through
`app/pair.tsx`. Older mobile releases can use the phone camera and website
button, but need an update to scan the website QR inside the app.

In the listener's Info panel, **Share the party** uses that same pairing code
for its QR only. Scan it from another phone with DiscoFish installed.
The WebView receives the session code
in a URL fragment; localhost is never offered as a party link.

Do not scan the **"In a browser"** code with this app: that one is a plain
`http://` LAN URL for a browser, and only resolves on the host's Wi-Fi.

The desktop serves the listener page on port 3456. Development startup rebuilds
the static listener after Forge clears `.vite`, so phones can load it immediately.
After editing the listener, run `pnpm run build:renderer` in `electron-app` and
reconnect the phone to load those changes.

Bare-side logs don't reach Metro. On iOS use Console.app (subsystem `bare`);
on Android use `adb logcat`.

## Building your own version

`app.json` and `eas.json` hold DiscoFish's own bundle identifier, Expo project
and App Store ids. Replace them with yours before building with EAS.

## Release checks

Android releases enable R8 code optimisation, obfuscation and resource shrinking.
`withAndroidReleaseOptimizations` selects the optimising ProGuard defaults during
prebuild. Keep the generated mapping file with each release for crash analysis.
Test the release build: pairing must still start the native Bare worklet, load the
listener and play audio after shrinking.

Check pairing, scanning and the report dialog in portrait, landscape and a small
resized window. Both platforms support rotation; controls must remain reachable
with the keyboard open and clear of system bars and display cutouts.

## Verifying the bridge without a phone

The bridge core runs under plain Node:

```sh
node --input-type=module -e "
import net from 'node:net'
import { startBridge } from './worklet/bridge.mjs'
const b = await startBridge('<pairing code>', { net })
console.log('listener at http://127.0.0.1:' + b.port + '/')
"
```

## Known v1 limitations

- iOS declares `UIBackgroundModes: audio`; Android playback may pause when the
  app is backgrounded — a foreground service is the eventual fix.
- Remote listeners negotiate Opus (~128 kbps); a PCM fallback costs ~3 Mbps.
