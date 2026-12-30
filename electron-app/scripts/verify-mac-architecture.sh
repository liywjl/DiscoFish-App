#!/usr/bin/env bash
set -euo pipefail
script_dir="$(cd "$(dirname "$0")" && pwd)"
exec node "$script_dir/verify-mac-architecture.cjs" "${1:?Specify a .app path}" "${2:?Specify x64 or arm64}"
