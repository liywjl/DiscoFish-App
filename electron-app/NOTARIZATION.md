# Developer ID Notarization Workflow (macOS)

This project uses **Electron Forge**. The Forge config auto-enables signing and notarization when the appropriate env vars are set.

## 1) One-time prerequisites

- Install Xcode Command Line Tools: `xcode-select --install`
- Generate a Certificate Signing Request in Keychain Access and upload it to developer.apple.com to obtain a **Developer ID Application** certificate. Double-click the downloaded `.cer` so it pairs with your private key in the login keychain.
- Generate an app-specific password at [appleid.apple.com](https://appleid.apple.com) → Sign-In and Security → App-Specific Passwords.

## 2) Required environment variables

- `CSC_NAME` — full signing identity, e.g. `Developer ID Application: Your Name (TEAMID)`
- `APPLE_ID` — your Apple ID email
- `APPLE_APP_SPECIFIC_PASSWORD` — the app-specific password (not your Apple ID password)
- `APPLE_TEAM_ID` — 10-character team id (developer.apple.com → Membership)

Verify:

```bash
pnpm run check:notarize-env
```

## 3) Build, sign, notarize

```bash
pnpm run dist:mac:notarized
```

What this runs:

1. `check:notarize-env` — fails fast if any of the four env vars are missing.
2. `build:swift` — compiles the `AudioCapture` helper.
3. `electron-forge make --platform=darwin` — builds renderer/main via Vite, packages the app, signs with `CSC_NAME`, and submits to Apple's notary service. The nested Swift helper is signed recursively as part of the app bundle.

Artifacts land in `out/make/`.

If any of the four env vars is unset, Forge produces an **unsigned** build (useful for local dev but unsuitable for distribution).

## 4) Verify final artifacts

Point the verify script at either the `.app` or the `.dmg`:

```bash
pnpm run verify:mac-build -- "out/make/DiscoFish-darwin-<arch>/DiscoFish.app"
# or
pnpm run verify:mac-build -- "out/make/<dmg-path>.dmg"
```

This runs `codesign --verify` and `spctl --assess` to confirm the artifact is signed, notarized, and accepted by Gatekeeper.

## 5) Releases

[Release scripts](../scripts/release/README.md) run these steps and check the
result. Never commit the variables above or a signing certificate.
