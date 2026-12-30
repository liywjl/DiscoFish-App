#!/usr/bin/env bash
# Runs the local checks a release needs, stopping at the first failure.
# Usage: scripts/release/check.sh
set -euo pipefail
cd "$(dirname "$0")/../.."

step() {
  echo "==> $*"
  "$@"
}

step pnpm install --frozen-lockfile
step pnpm lint
step pnpm --filter ./electron-app exec tsc --noEmit
step pnpm test
step pnpm --filter ./electron-app run build
step pnpm --filter ./electron-app run test:cli
if [[ "$(uname)" == Linux ]]; then
  step node electron-app/scripts/smoke-linux-capture.cjs
fi
echo "All release checks passed."
