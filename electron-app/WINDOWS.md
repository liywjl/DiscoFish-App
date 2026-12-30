# Running on Windows

DiscoFish supports 64-bit Windows 10 and later. It captures the current output
device through Windows loopback audio, with no virtual audio driver required.

## Development

Use Node 24 and the pnpm version pinned in the root `package.json`:

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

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

- `squirrel.windows/x64/DiscoFish-1.0.6 Setup.exe` is the shareable installer.
- `zip/win32/x64/DiscoFish-win32-x64-1.0.6.zip` is the portable build.

Before publishing, quit the development app and install the generated installer.
Open DiscoFish from its installed shortcut and confirm the host screen appears.
Select System Audio and confirm the meter responds to playing audio. Repeat the
startup check with the portable build. Development mode does not exercise the
unresolved renderer imports that shipped in Windows 1.0.5.

The installer is currently unsigned, so Windows SmartScreen may warn on first
download. Code-sign it before promoting the Windows download broadly.

## Building from macOS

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

## Publishing

Publish the installer as `DiscoFish-VERSION-windows-x64.exe` and register a
`windows` release whose download URL is
`https://discofishapp.com/releases/windows/VERSION/DiscoFish-VERSION-windows-x64.exe`.
The website download card and desktop update check already use that platform id.
