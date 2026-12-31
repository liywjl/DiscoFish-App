#!/usr/bin/env bash
# Builds and checks the Linux x64 ZIP on a Linux machine with PipeWire tools.
# Usage: scripts/release/build-linux.sh [--upload]
# --upload creates the GitHub release linux-vVERSION.
set -euo pipefail
cd "$(dirname "$0")/../.."
source scripts/release/common.sh

[[ "$(uname)" == Linux ]] || fail "Run this on Linux."
[[ -z "${1:-}" || "$1" == --upload ]] || fail "Usage: scripts/release/build-linux.sh [--upload]"

require_up_to_date_main
version=$(app_version)
[[ -f "$(notes_file "$version")" ]] || fail "Missing $(notes_file "$version"); run prepare.sh first."
output="$PWD/$(release_directory "$version" linux)"
commit=$(git rev-parse HEAD)

if [[ -f "$output/COMMIT" && "$(cat "$output/COMMIT")" == "$commit" ]]; then
  echo "Reusing the build of $commit in $output"
else
  pnpm install --frozen-lockfile
  cd electron-app
  rm -rf out/make out/DiscoFish-linux-x64
  pnpm run make:linux
  node scripts/verify-desktop-package.cjs out/DiscoFish-linux-x64 linux x64
  if [[ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]]; then
    pnpm run test:packaged out/DiscoFish-linux-x64
  else
    xvfb-run -a pnpm run test:packaged out/DiscoFish-linux-x64
  fi
  cd ..

  zips=(electron-app/out/make/zip/linux/x64/*.zip)
  [[ ${#zips[@]} -eq 1 && -f "${zips[0]}" ]] || fail "Expected one ZIP in electron-app/out/make/zip/linux/x64."
  rm -rf "$output"
  mkdir -p "$output"
  zip="$output/DiscoFish-$version-linux-x64.zip"
  cp "${zips[0]}" "$zip"
  unzip -tq "$zip"
  write_manifest "$version" linux "$zip" "Linux x64 with PipeWire" "$output/release-linux.json"
  echo "$commit" > "$output/COMMIT"
  (cd "$output" && shasum -a 256 "$(basename "$zip")" release-linux.json > SHA256SUMS)
  echo "DiscoFish $version for Linux is built and verified in $output"
fi

if [[ "${1:-}" != --upload ]]; then
  echo "Next: scripts/release/build-linux.sh --upload"
  exit 0
fi

verify_release_directory "$output" "$version"
notes=$(mktemp)
trap 'rm -f "$notes"' EXIT
{
  cat "$(notes_file "$version")"
  echo
  echo "Linux is distributed as an x64 ZIP and requires PipeWire tools."
} > "$notes"
stage=(--latest=false)
is_alpha "$version" && stage=(--prerelease)
gh release create "linux-v$version" --repo "$repository" --target "$commit" "${stage[@]}" \
  --title "DiscoFish $version for Linux" --notes-file "$notes" \
  "$output/DiscoFish-$version-linux-x64.zip" "$output/release-linux.json" "$output/SHA256SUMS"
echo "Created: https://github.com/$repository/releases/tag/linux-v$version"
