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
   [`motifs`](src/renderer/themes/motifs). Use `currentColor` for
   the ink, `var(--pop)` for the accent and `var(--sea)` for the background.
   [`DiscoMotif.tsx`](src/renderer/themes/motifs/DiscoMotif.tsx)
   is a short one to copy.
3. Add it to [`motifs/index.ts`](src/renderer/themes/motifs/index.ts).
   A new `ink` also needs a plain name in
   [`channel-colours.ts`](src/shared/channel-colours.ts). TypeScript complains until
   you do both.
4. Make parts of it move with a class such as `float`, `sway`, `slide`, `rotate`,
   `ripple` or `breathe`, from
   [`channel-theme.css`](src/renderer/themes/channel-theme.css).

To see it, give a track your theme's id in
[`scripts/demo/tracks.mjs`](scripts/demo/tracks.mjs), run `pnpm demo` and tap
**Show my colour**. Then check that its text is readable:

```sh
pnpm --filter ./electron-app exec vitest run src/shared/channel-themes.test.ts
```

## How themes behave

- Animated themes are off by default. The setting applies to the host and every guest, and is saved on the host.
- Switching them off leaves plain colours. Playback and the chosen themes don't change.
- Jellyfish, sonar fish, crabs, reef fish, sardines, kraken and angler gain smaller creatures as guests join, up to 10, 20 or 30 depending on the space. The guest count shows the full number.
- Text on dark surfaces keeps at least 4.5:1 contrast.
- **Animations on/off** in the theme display is saved in that browser. Reduced motion on the device always turns animation off.
- Tapping the artwork (or Enter or Space) speeds it up for 2.2 seconds, up to 3×. Audio speed doesn't change.
- A channel's theme is set with the `update` channel command. Unknown IDs are rejected.

To run the host and guest browser checks:

```sh
pnpm --filter ./electron-app exec playwright test --config playwright.themes.config.ts
```

It starts Vite on port 5174 with made-up responses. Set `THEME_SCREENSHOTS_DIR` to
an absolute folder to save screenshots.

## Check the theme display on phones

In the listener, select a channel and tap **Show my colour**. The display keeps
play/pause, status, resync and an exit button.

Full screen and keeping the screen awake depend on the browser. Without them the
display still fills the window.

On a real iPhone and Android phone, in the browser and the app: change a colour on
the host, pause and resume, leave and return, remove the channel and exit. Audio
should continue on entering and leaving.
