#!/usr/bin/env bash
set -euo pipefail

missing=0

require_var() {
  local name="$1"
  if [[ -z "${!name:-}" ]]; then
    echo "Missing required env var: $name"
    missing=1
  fi
}

require_var APPLE_ID
require_var APPLE_APP_SPECIFIC_PASSWORD
require_var APPLE_TEAM_ID
require_var CSC_NAME

if [[ $missing -ne 0 ]]; then
  echo ""
  echo "Set the missing variables and retry."
  exit 1
fi

echo "Notarization/signing env vars look good."
