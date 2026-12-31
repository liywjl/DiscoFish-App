# Channel themes

Channels use plain colours unless you turn animated themes on. In Advanced hosting,
the palette button on a channel picks its colour.

For moving artwork, open **User settings** and switch on **Animated themes**. The
palette button then opens the illustrated themes: preview one and choose **Apply
theme**. Cancel leaves the channel unchanged.

## Add a theme

1. Add an entry to `CHANNEL_THEMES` in
   [`channel-themes.ts`](src/shared/channel-themes.ts): a name, a family and three
   colours. `background` is the sea, `ink` the main colour, `accent` the highlight.
2. Draw it as SVG on a 400 × 300 canvas, in its own file under
   [`motifs`](src/renderer/components/channel-theme/motifs). Use `currentColor` for
   the ink, `var(--pop)` for the accent and `var(--sea)` for the background.
   [`DiscoMotif.tsx`](src/renderer/components/channel-theme/motifs/DiscoMotif.tsx)
   is a short one to copy.
3. Add it to [`motifs/index.ts`](src/renderer/components/channel-theme/motifs/index.ts).
   A new `ink` also needs a plain name in
   [`channel-colours.ts`](src/shared/channel-colours.ts). TypeScript complains until
   you do both.
4. Make parts of it move with a class such as `float`, `sway`, `slide`, `rotate`,
   `ripple` or `breathe`, from
   [`channel-theme.css`](src/renderer/components/channel-theme/channel-theme.css).

To see it, give a track your theme's id in
[`scripts/demo/tracks.mjs`](scripts/demo/tracks.mjs), run `pnpm demo` and tap
**Show my colour**. Then check that its text is readable:

```sh
pnpm --filter ./electron-app exec vitest run src/shared/channel-themes.test.ts
```

## How themes behave

Animated themes are off by default. Switching them on shows the artwork to the host
and every connected listener. The choice is saved on the host and restored after
restart. Switching them off leaves plain colours, without changing playback or the
host’s selected themes.

Jellyfish, sonar fish, crabs, reef fish, sardines, kraken and angler artwork gain
smaller background creatures as listeners join. Stable positions vary in depth and
direction; total creatures cap at 10, 20 or 30 according to artwork area. The full
numeric listener count remains visible. Other themes retain their original motifs.

The palettes live in `src/shared/channel-themes.ts`; SVG artwork and motion live
in `src/renderer/components/channel-theme`. Text and dark-surface indicators use
colours with at least 4.5:1 contrast. Themes animate in the picker preview and, when
the host enables animated themes, during playback in the theme display. Its
**Animations on/off** control saves a motion preference for that browser; it does
not enable themes when the host has disabled them. Reduced motion on the device
always disables animation.
Tap the artwork (or use Enter/Space) for a brief speed boost that eases back over
2.2 seconds. Repeated taps are capped at 3× speed. Turning animations off, pausing
playback, or changing themes cancels the boost; audio speed is unchanged.

The host API and listener broadcasts carry an optional `theme` ID alongside `color`.
Omitting `theme` preserves an existing selection; `null` clears it. Unknown IDs are
rejected. Themes survive a host page refresh within the running server session.

Run `pnpm --filter ./electron-app exec playwright test --config playwright.themes.config.ts`
from the repo root for the local host/listener browser checks. This starts Vite on
5174 and uses API/WebSocket fixtures; no native capture is needed. Set
`THEME_SCREENSHOTS_DIR` to an absolute directory to capture the review screenshots.
