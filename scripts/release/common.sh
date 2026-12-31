# Shared by the release scripts; source it from the repository root.

repository="${GITHUB_REPO:-liywjl/DiscoFish-App}"
site_url="${DEPLOY_SITE_URL:-https://discofishapp.com}"

fail() {
  echo "$*" >&2
  exit 1
}

require_version_format() {
  [[ "$1" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "Version must be in MAJOR.MINOR.PATCH form."
}

app_version() {
  node -p 'require("./electron-app/package.json").version'
}

# Usage: require_up_to_date_main [PATH_ALLOWED_TO_CHANGE]
require_up_to_date_main() {
  git fetch -q origin main
  local changes
  if [[ -n "${1:-}" ]]; then
    changes=$(git status --porcelain -- . ":!$1")
  else
    changes=$(git status --porcelain)
  fi
  [[ -z "$changes" ]] || fail "Commit or set aside local changes first."
  [[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main)" ]] ||
    fail "Build from origin/main: git switch main && git pull --ff-only"
}

is_alpha() {
  [[ "$1" == 0.* ]]
}

release_directory() {
  echo "electron-app/out/release/$1/$2"
}

notes_file() {
  echo "electron-app/release-notes/$1.md"
}

# The first paragraph of the notes is the summary the app's update prompt shows.
notes_summary() {
  awk 'NF { printf "%s%s", separator, $0; separator = " "; found = 1; next } found { exit }' "$(notes_file "$1")"
}

sha256_of() {
  shasum -a 256 "$1" | cut -d ' ' -f 1
}

# Usage: write_manifest VERSION PLATFORM DOWNLOAD MIN_SYSTEM OUTPUT
write_manifest() {
  VERSION="$1" PLATFORM="$2" FILE_NAME="$(basename "$3")" MIN_SYSTEM="$4" \
    SUMMARY="$(notes_summary "$1")" SHA256="$(sha256_of "$3")" SIZE="$(wc -c < "$3")" SITE="$site_url" \
    node -e '
      const env = process.env;
      const manifest = {
        version: env.VERSION,
        platform: env.PLATFORM,
        downloadUrl: `${env.SITE}/releases/${env.PLATFORM}/${env.VERSION}/${env.FILE_NAME}`,
        releaseNotes: env.SUMMARY,
        minSystemVersion: env.MIN_SYSTEM,
        sha256: env.SHA256,
        sizeBytes: Number(env.SIZE.trim()),
      };
      process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
    ' > "$5"
}

# Checks SHA256SUMS and that each manifest names its download's checksum.
verify_release_directory() {
  (
    cd "$1"
    shasum -a 256 -c SHA256SUMS > /dev/null
    for manifest in release-*.json; do
      node -e '
        const fs = require("node:fs");
        const crypto = require("node:crypto");
        const manifest = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
        const file = manifest.downloadUrl.split("/").pop();
        const sum = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
        if (manifest.version !== process.argv[2] || manifest.sha256 !== sum) {
          console.error(`${process.argv[1]} does not match ${file}`);
          process.exit(1);
        }
      ' "$manifest" "$2"
    done
  )
}
