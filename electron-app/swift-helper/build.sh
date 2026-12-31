#!/bin/bash

# Build the Swift audio capture helper

set -euo pipefail

# The helper captures audio via ScreenCaptureKit, so it only builds on macOS.
# Linux uses the PipeWire helper in src/main/recorders/linux/helper.ts instead, which
# needs no build step — skip rather than fail the whole build.
if [ "$(uname)" != "Darwin" ]; then
	echo "⏭️  Skipping Swift helper build on $(uname) (macOS only)"
	exit 0
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

echo "🔨 Building Swift Audio Capture Helper..."

# Match Electron's target, including when cross-compiling on Apple Silicon.
ARCH="${1:-$(uname -m)}"
case "$ARCH" in
  x64|x86_64) ARCH=x86_64 ;;
  arm64) ;;
  *) echo "Unsupported helper architecture: $ARCH" >&2; exit 1 ;;
esac
swift build -c release --arch "$ARCH"
BIN_DIR="$(swift build -c release --arch "$ARCH" --show-bin-path)"
/usr/bin/lipo "$BIN_DIR/AudioCapture" -verify_arch "$ARCH"

# Copy binary to expected location
cp "$BIN_DIR/AudioCapture" .
chmod +x AudioCapture

echo "✅ Build complete!"
echo "   Binary: $SCRIPT_DIR/AudioCapture"
