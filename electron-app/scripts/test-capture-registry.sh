#!/bin/bash
set -euo pipefail

HELPER_DIR="$(cd "$(dirname "$0")/../swift-helper" && pwd)"
TEST_DIR="$(mktemp -d)"
trap 'rm -rf "$TEST_DIR"' EXIT

xcrun swiftc "$HELPER_DIR/Sources/CaptureRegistry.swift" \
    "$HELPER_DIR/Tests/CaptureRegistry/main.swift" -o "$TEST_DIR/capture-registry-test"
"$TEST_DIR/capture-registry-test"
