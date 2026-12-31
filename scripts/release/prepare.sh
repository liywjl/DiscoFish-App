#!/usr/bin/env bash
# Sets the desktop version, runs the local checks and pushes the release commit to main.
# Usage: scripts/release/prepare.sh VERSION
set -euo pipefail
cd "$(dirname "$0")/../.."
source scripts/release/common.sh

version="${1:?Usage: scripts/release/prepare.sh VERSION}"
require_version_format "$version"

notes=$(notes_file "$version")
[[ "$(git branch --show-current)" == main ]] || fail "Switch to main first."
git pull -q --ff-only origin main
require_up_to_date_main "$notes"

[[ -f "$notes" ]] ||
  fail "Write $notes first. Its first paragraph is the summary the app's update prompt shows."
if gh release view "v$version" --repo "$repository" > /dev/null 2>&1; then
  fail "Release v$version already exists. Never reuse a version for different bytes."
fi

current=$(app_version)
node -e '
  const [current, next] = process.argv.slice(1).map((v) => v.split(".").map(Number));
  const firstDifference = next.map((part, i) => part - current[i]).find((d) => d !== 0);
  if (firstDifference < 0) process.exit(1);
' "$current" "$version" || fail "$version is older than the current $current."

bash scripts/release/check.sh

node -e '
  const fs = require("node:fs");
  const path = "electron-app/package.json";
  const text = fs.readFileSync(path, "utf8");
  fs.writeFileSync(path, text.replace(/"version": "[^"]+"/, () => `"version": "${process.argv[1]}"`));
' "$version"
[[ "$(app_version)" == "$version" ]] || fail "Could not set the version in electron-app/package.json."

git add electron-app/package.json "$notes"
git diff --cached --quiet || git commit -q -m "Prepare desktop $version release"
git push -q origin main
echo "main is at $(git rev-parse --short HEAD), version $version. Next: scripts/release/build-mac.sh"
