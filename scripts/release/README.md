# Making a desktop release

Run these from the repository root. Each script stops at the first failure and
says what to run next. Nothing is published until a step says `--upload`.

## Version numbers

DiscoFish is in alpha, so versions are `0.MINOR.PATCH`.

- Raise `MINOR` for a new feature, or for anything that changes or breaks what people already use.
- Raise `PATCH` when a release only fixes things.
- Every release has notes, a Git tag and a GitHub release. Alphas are marked as pre-releases.
- Never reuse a number, even for a build that was pulled.
- 1.0.0 to 1.0.9 came before the alpha numbering and count as older than every `0.` version.
  The first stable release is therefore 1.1.0.
- The phone app keeps its own number, because the app stores only accept higher ones.

## Mac signing, once

- Install the Xcode command line tools: `xcode-select --install`.
- Create a **Developer ID Application** certificate at developer.apple.com and add it to your login keychain.
- Create an app-specific password at [appleid.apple.com](https://appleid.apple.com).

Put these in the environment or in `electron-app/.env`, and never commit them:

| Variable | Value |
| --- | --- |
| `CSC_NAME` | The full identity, such as `Developer ID Application: Your Name (TEAMID)` |
| `APPLE_ID` | Your Apple ID email |
| `APPLE_APP_SPECIFIC_PASSWORD` | The app-specific password |
| `APPLE_TEAM_ID` | Your 10-character team ID |

Without them, Forge makes a locally signed build that is only good for testing.

## On the Mac

1. Write `electron-app/release-notes/VERSION.md`. Its first paragraph is the
   summary the app's update prompt shows; the whole file becomes the GitHub
   release notes.
2. `scripts/release/prepare.sh VERSION` runs the checks, then commits the
   version and notes and pushes them to main.
3. `scripts/release/build-mac.sh arm64`, then `scripts/release/build-mac.sh x64`
   for Intel. Each builds, signs, notarizes and checks one DMG into
   `electron-app/out/release/VERSION/macos/`.
4. Install the DMG and test by hand as in
   [TESTING-MAC.md](../../electron-app/TESTING-MAC.md): capture, a phone listening
   over LAN and P2P, pause and resume. Test each architecture on its own
   hardware; starting under Rosetta does not prove Intel capture. If Intel
   doesn't pass, skip it and say in the notes that Intel stays on its current release.
5. Publish the files. Uploading to discofishapp.com and registering the update
   are done from the maintainers' private website repository.

To check a signed app or DMG again:

```sh
pnpm --filter ./electron-app run verify:mac-build -- out/make/NAME.dmg
```

## On a Linux machine

1. `scripts/release/build-linux.sh` builds and checks the ZIP, including the
   packaged smoke under Xvfb.
2. `scripts/release/build-linux.sh --upload` creates the GitHub release `linux-vVERSION`
   with the ZIP, `release-linux.json` and `SHA256SUMS`. The website reads that
   manifest for Linux downloads and update checks.

## Windows

Windows is built by hand, and the installer is not signed yet. Run the checks,
then build:

```powershell
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm --filter ./electron-app run make:windows
node electron-app/scripts/verify-desktop-package.cjs electron-app/out/DiscoFish-win32-x64 win32 x64
pnpm --filter ./electron-app run test:packaged out/DiscoFish-win32-x64
```

Then follow [WINDOWS.md](../../electron-app/WINDOWS.md#check-the-build).

Publish the installer as `DiscoFish-VERSION-windows-x64.exe` and register a
`windows` release with the download URL
`https://discofishapp.com/releases/windows/VERSION/DiscoFish-VERSION-windows-x64.exe`.

## What the packaged smoke test covers

`pnpm --filter ./electron-app run test:packaged` runs the built app hidden, with
temporary settings. It checks host access, channel edits, a synthetic tone
reaching a guest page and, on a Mac, that the capture helper starts.

It does not capture or play real audio. Logs and screenshots are in
`electron-app/test-results/`.

## Before publishing

- Keep the files, their SHA-256 checksums, the commit and the test results together.
- Rebuild and check again after any source change.
- Test on a real iPhone and Android phone: LAN and P2P, channel switching, full
  screen colour, screen lock, Bluetooth, reconnecting and 30 minutes of playback.
- Compare two phones by ear.
- Run the [load tests](../capacity/README.md) one at a time.
