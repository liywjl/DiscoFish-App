#!/usr/bin/env bash
# Builds, signs, notarizes and checks the macOS DMG for one architecture.
# Usage: scripts/release/build-mac.sh [arm64|x64]   (defaults to this Mac's)
# Needs CSC_NAME, APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD and APPLE_TEAM_ID,
# in the environment or in electron-app/.env (see electron-app/NOTARIZATION.md).
set -euo pipefail
cd "$(dirname "$0")/../.."
source scripts/release/common.sh

[[ "$(uname)" == Darwin ]] || fail "Run this on a Mac."
arch="${1:-$(node -p process.arch)}"
[[ "$arch" == arm64 || "$arch" == x64 ]] || fail "Architecture must be arm64 or x64."

require_up_to_date_main
version=$(app_version)
[[ -f "$(notes_file "$version")" ]] || fail "Missing $(notes_file "$version"); run prepare.sh first."
output="$PWD/$(release_directory "$version" macos)"
commit=$(git rev-parse HEAD)
if [[ -f "$output/COMMIT" && "$(cat "$output/COMMIT")" != "$commit" ]]; then
  fail "$output holds a build from another commit. Remove it, then build both architectures again."
fi

pnpm install --frozen-lockfile
cd electron-app
if [[ -f .env ]]; then
  set -a
  source ./.env
  set +a
fi
bash scripts/check-notarize-env.sh

rm -rf out/make "out/DiscoFish-darwin-$arch"
pnpm exec electron-forge make --platform=darwin --arch="$arch" --targets=@electron-forge/maker-dmg
app="out/DiscoFish-darwin-$arch/DiscoFish.app"
node scripts/verify-mac-architecture.cjs "$app" "$arch"
node scripts/smoke-mac.cjs "$app"
pnpm run test:packaged "$app"

dmgs=(out/make/*.dmg)
[[ ${#dmgs[@]} -eq 1 && -f "${dmgs[0]}" ]] || fail "Expected one DMG in out/make."
mkdir -p "$output"
dmg="$output/DiscoFish-$version-macos-$arch.dmg"
cp "${dmgs[0]}" "$dmg"

echo "==> Notarizing $(basename "$dmg")"
codesign --sign "$CSC_NAME" --timestamp "$dmg"
xcrun notarytool submit "$dmg" --apple-id "$APPLE_ID" --password "$APPLE_APP_SPECIFIC_PASSWORD" \
  --team-id "$APPLE_TEAM_ID" --wait --output-format json > "$output/notary-$arch.json"
node -e '
  const result = require(process.argv[1]);
  if (result.status !== "Accepted") {
    console.error(`Notarization ${result.status}: xcrun notarytool log ${result.id}`);
    process.exit(1);
  }
' "$output/notary-$arch.json"
xcrun stapler staple "$dmg"
bash scripts/verify-mac-build.sh "$dmg" "$arch"

cd ..
write_manifest "$version" "macos-$arch" "$dmg" 13.0 "$output/release-macos-$arch.json"
echo "$commit" > "$output/COMMIT"
(cd "$output" && shasum -a 256 DiscoFish-*.dmg release-macos-*.json > SHA256SUMS)
echo "DiscoFish $version for macOS $arch is built and verified in $output"
echo "Next: test it by hand (electron-app/TESTING-MAC.md), then publish it."
