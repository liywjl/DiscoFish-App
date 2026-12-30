#!/bin/bash
set -euo pipefail

HELPER_DIR="$(cd "$(dirname "$0")/../swift-helper" && pwd)"
TEST_DIR="$(mktemp -d)"
trap 'rm -rf "$TEST_DIR"' EXIT

xcrun swiftc "$HELPER_DIR/Sources/DeviceCapture.swift" \
    "$HELPER_DIR/Tests/DeviceCapture/main.swift" -o "$TEST_DIR/device-capture-test"
"$TEST_DIR/device-capture-test" "$@"
