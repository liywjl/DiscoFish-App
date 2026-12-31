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

## On the Mac

1. Write `electron-app/release-notes/VERSION.md`. Its first paragraph is the
   summary the app's update prompt shows; the whole file becomes the GitHub
   release notes.
2. `scripts/release/prepare.sh VERSION` runs the checks, then commits the
   version and notes and pushes them to main.
3. `scripts/release/build-mac.sh arm64`, then `scripts/release/build-mac.sh x64`
   for Intel. Each builds, signs, notarizes and checks one DMG into
   `electron-app/out/release/VERSION/macos/`. Signing needs the four variables in
   [NOTARIZATION.md](../../electron-app/NOTARIZATION.md), in the environment or
   `electron-app/.env`.
4. Install the DMG and test by hand as in
   [TESTING-MAC.md](../../electron-app/TESTING-MAC.md): capture, a phone listening
   over LAN and P2P, pause and resume. Skip Intel if it doesn't pass on a real
   Intel Mac; the release notes then say Intel stays on its current release.
5. Publish the files. Uploading to discofishapp.com and registering the update
   are done from the maintainers' private website repository.

## On a Linux machine

1. `scripts/release/build-linux.sh` builds and checks the ZIP, including the
   packaged smoke under Xvfb.
2. `scripts/release/build-linux.sh --upload` creates the GitHub release `linux-vVERSION`.

Windows is built by hand; see [RELEASING.md](../../electron-app/RELEASING.md).
