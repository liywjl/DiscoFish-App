# Testing on a Mac

Needs macOS 13 or later. Build on a Mac of the architecture you are testing:

```sh
cd electron-app
arch=$(node -p process.arch)
pnpm exec electron-forge make --platform=darwin --arch="$arch" --targets=@electron-forge/maker-dmg
node scripts/verify-mac-architecture.cjs "out/DiscoFish-darwin-$arch/DiscoFish.app" "$arch"
node scripts/smoke-desktop.cjs "out/DiscoFish-darwin-$arch/DiscoFish.app"
bash scripts/verify-mac-build.sh out/make/NAME.dmg "$arch" --unsigned-test
```

- Without signing credentials, the build is only locally signed, so Gatekeeper may reject it.
- The smoke test keeps the app hidden. It checks startup, host controls and that the helper starts, not real capture.
- If you share a test DMG, send the commit and its SHA-256 checksum with it.
- Signed builds are covered in [Making a release](../scripts/release/README.md).

## Install and test

1. Quit any running DiscoFish. Keep your previous app elsewhere if you want to
   return to it. Mount the locally built DMG and copy DiscoFish.app to Applications.
2. Open the app normally. Because this test build is locally ad-hoc signed, not notarized,
   macOS may refuse it initially. For this build that you obtained from your own
   repository, use System Settings → Privacy & Security → Open Anyway if offered, then
   confirm Open. Do not disable Gatekeeper globally. Record any error if this
   approval option is unavailable.
3. Record Mac model/processor, macOS version, commit and the exact launch error
   if any. Test from a fresh macOS user account when checking permission prompts.
4. Allow the requested Screen Recording/audio capture permission. If macOS asks
   for a relaunch, quit and reopen. Also test denying permission and recovering
   through System Settings.
5. Play a local, non-DRM audio file in VLC. Select VLC in DiscoFish; check the
   level meter, join from a phone on the same Wi-Fi, and listen for audio.
6. Test stop/start, changing source, disconnect/reconnect and sleep/wake. Run a
   30-minute session and note dropouts or persistent timing problems.

## First-launch installation

Use a fresh macOS user account for each first-launch scenario. Launch the packaged
app from Downloads or the mounted DMG. Before the main window appears, choose
**Move to Applications** and verify the app reopens from Applications. If a copy
already exists, verify the replace/open confirmation and its Cancel option.

In another fresh account, choose **Keep Current Location** (or press Escape).
The app should open normally and should not ask again on later launches. Cancel
any macOS authorization request during a move and verify startup continues.
Launching from Applications or running the development app should never prompt.
The packaged smoke test skips this native dialog using its temporary profile.

## Recording setup locally

Run `pnpm --filter ./electron-app run package` and open the resulting app in
`electron-app/out/DiscoFish-darwin-<arch>/`. Quit other instances first. Use the
packaged app for native permission testing; development builds may appear as
Electron or AudioCapture in Settings.

1. With recording access removed, launch the app. The setup modal should appear
   without a native prompt or a source list.
2. On fresh setup, click **Request access**, then deny the native request. The modal must
   keep the same button in place, now labelled **Open System Settings**. Later
   launches go straight to Settings.
3. Open Settings, enable the app, and return. Access is checked automatically.
   Use **Already enabled?** to restart if needed, then select
   a playing source and verify audio on a listener.
4. Revoke access and return to DiscoFish. Check that capture is blocked and the
   setup modal returns in both host views and from the input picker. Closing
   setup must leave the host layout unchanged; the header can reopen it.

The permission unit/browser tests simulate denial and recovery; they do not
prove native consent or audible capture. The illustration contains no real
account details or other installed apps.

## Microphone inputs

1. Open the input picker and choose **Microphones**. Devices should appear without
   a permission prompt. Select the built-in microphone to avoid activating a
   Bluetooth headset microphone.
2. In a fresh macOS account, select a microphone and test denying access. The
   selection must remain unselected, with local guidance to open System Settings.
   Enable access, restart if required, and retry. Existing grants produce no new prompt.
3. Speak near the selected microphone and verify audio on a listener. Remove and
   reselect it several times; the picker and application controls must stay responsive.
4. When available, select two physical microphones or individual interface inputs.
   Verify both contribute audio, removing one preserves the other, and disconnecting
   a selected device leaves it removable. Screen Recording permission must not block
   microphone selection.

## Audio device inputs

After changing how devices are captured, test installed, idle virtual loopback
devices:

```sh
bash electron-app/scripts/test-device-capture.sh 'BlackHole 2ch' 'BlackHole 16ch'
```

This sends a test signal through every stereo pair and checks the captured samples.
Device names can be substituted for other virtual loopback drivers.

## Helper checks

`bash electron-app/scripts/test-capture-registry.sh` compiles and tests the helper's
list of running captures. It needs only Xcode's command line tools.

For a real capture test, run `node scripts/capture-mac.cjs` from `electron-app`
with recording permission. It opens a browser window and plays a quiet tone.

## Send a useful report

Include the build commit, Mac/macOS details, what you did, what you expected,
what happened, and whether the failure was download, install, launch, permission,
capture or playback. A screenshot of the exact error is especially useful.

If more detail is needed, quit the app and launch its executable from Terminal:

```sh
/Applications/DiscoFish.app/Contents/MacOS/DiscoFish
```

Copy only the relevant error lines after reviewing them, since output can include
window titles and local paths. **Report a problem** in the app saves a diagnostic
file; nothing is uploaded automatically.

## Quitting and full screen

For quit failures, capture executable output and try the application's **Quit
DiscoFish** menu as well as Cmd-Q. The `[quit]` lines distinguish a delivered quit
request, cleanup stages, resumed quit and process exit. Record the process and
port status separately; closing the window alone does not quit on macOS.

For packaged fullscreen failures, run both checks sequentially with port 3456 free:

```sh
node scripts/smoke-desktop.cjs "/path/to/DiscoFish.app" --on-screen
node scripts/smoke-desktop.cjs "/path/to/DiscoFish.app" --on-screen --fullscreen-resize-stress
```

`--on-screen` shows the window and takes over the screen, which the real macOS
full screen change needs. Without it, the app stays hidden and full screen stays
inside the page.

The standard check leaves full screen before changing size. The stress check
resizes during full screen, then closes and reopens the display. Keep the reports
from both. Neither tests the real Escape key.
