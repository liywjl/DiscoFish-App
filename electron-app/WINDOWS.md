# Running on Windows

DiscoFish supports 64-bit Windows 10 and later. It captures the current output
device through Windows loopback audio, with no virtual audio driver required.

## Development

See [Get it running](../CONTRIBUTING.md#get-it-running).

Choose **System Audio** as a channel input. It includes every sound sent to the
current Windows output device, including notifications. Per-application and
per-window isolation are not available on Windows.

Windows Firewall may prompt on first launch. Allow private-network access for
phones and laptops on the same network to reach TCP port 3456.

## Build and verify

```powershell
pnpm --filter ./electron-app run make:windows
node electron-app/scripts/verify-windows-audio.cjs
```

The audio verifier launches the development app through Electron's test runtime
and Vite, selects System Audio, plays a generated test melody, and fails unless
the host registers a stream and receives non-zero audio samples. It does not
verify the packaged renderer. Build outputs are under
`electron-app/out/make/`:

- `squirrel.windows/x64/DiscoFish-VERSION Setup.exe` is the installer.
- `zip/win32/x64/DiscoFish-win32-x64-VERSION.zip` is the portable build.

## Check the build

Development mode doesn't exercise the packaged pages, so check the built app:

1. Quit the development app and run the installer.
2. Open DiscoFish from its shortcut and check the host screen appears.
3. Select **System Audio** and check the meter moves while audio plays.
4. Join from a second device, then pause, resume and restart.
5. Repeat the startup check with the portable build.

The installer is not signed, so Windows SmartScreen may warn on first download.

## Building from macOS or Linux

The Windows x64 application can be packaged on macOS:

```sh
pnpm --filter ./electron-app exec electron-forge package --platform=win32 --arch=x64
```

The output is `electron-app/out/DiscoFish-win32-x64`. Keep the entire directory,
including `resources/app.asar.unpacked`, when creating a portable ZIP.
Squirrel installer assembly additionally needs Wine and Mono, either on the
host or in a Linux environment. See the
[installer documentation](https://github.com/electron/windows-installer).
Building an installer does not verify native Windows startup or audio capture.

With electron-winstaller 5.4.4, Squirrel under Mono may fail with
`ShellExecuteEx failed: File not found`. Run this from the repository root and
retry; reinstalling removes the copies:

```sh
cp node_modules/electron-winstaller/vendor/7z-x64.exe node_modules/electron-winstaller/vendor/7z.exe
cp node_modules/electron-winstaller/vendor/7z-x64.dll node_modules/electron-winstaller/vendor/7z.dll
```

To publish, see [Making a release](../scripts/release/README.md#windows).
