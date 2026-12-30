#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <path-to-.app-or-.dmg> [x64|arm64] [--unsigned-test]"
  exit 1
fi

target="$1"
arch="${2:-}"
mode="${3:-signed}"
if [[ "$mode" != signed && "$mode" != --unsigned-test ]]; then
  echo "Unknown verification mode: $mode" >&2; exit 1
fi
if [[ "$mode" == --unsigned-test && -z "$arch" ]]; then
  echo "Unsigned test verification requires an architecture" >&2; exit 1
fi

if [[ ! -e "$target" ]]; then
  echo "Not found: $target"
  exit 1
fi

if [[ "$target" == *.dmg ]]; then
  echo "==> verify notarization ticket and mount disk image"
  if [[ "$mode" == signed ]]; then xcrun stapler validate "$target"; fi
  hdiutil verify "$target" -quiet
  mount_dir="$(mktemp -d)"
  cleanup() {
    hdiutil detach "$mount_dir" -quiet || true
    rmdir "$mount_dir" || true
  }
  trap cleanup EXIT
  hdiutil attach "$target" -readonly -nobrowse -mountpoint "$mount_dir" -quiet
  apps=("$mount_dir"/*.app)
  [[ ${#apps[@]} -eq 1 && -d "${apps[0]}" ]] || { echo "Expected one app in DMG" >&2; exit 1; }
  target="${apps[0]}"
fi

[[ "$target" == *.app ]] || { echo "Expected .app or .dmg" >&2; exit 1; }
if [[ -n "$arch" ]]; then
  script_dir="$(cd "$(dirname "$0")" && pwd)"
  node "$script_dir/verify-mac-architecture.cjs" "$target" "$arch"
fi
if [[ "$mode" == --unsigned-test ]]; then
  echo "Verified unsigned test payload. Signing and Gatekeeper acceptance remain unverified."
  exit 0
fi
echo "==> codesign verify"
codesign --verify --deep --strict --verbose=2 "$target"

echo "==> spctl assess"
spctl --assess --type execute --verbose=4 "$target"

echo ""
echo "Verification passed for: $target"
