#!/usr/bin/env node
// Verify the payload we actually ship, including addons stored inside app.asar.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createRequire } = require("node:module");
const forgeRequire = createRequire(require.resolve("@electron-forge/core"));
const asar = forgeRequire("@electron/asar");

const [bundle, arch] = process.argv.slice(2);
const machoArch = { arm64: "arm64", x64: "x86_64" }[arch];
if (!bundle?.endsWith(".app") || !machoArch) {
	throw new Error(
		"Usage: node verify-mac-architecture.cjs path/to/DiscoFish.app arm64|x64",
	);
}
const contents = path.join(bundle, "Contents");
const plist = (key) =>
	execFileSync(
		"/usr/libexec/PlistBuddy",
		["-c", `Print :${key}`, path.join(contents, "Info.plist")],
		{ encoding: "utf8" },
	).trim();
if (plist("LSMinimumSystemVersion") !== "13.0")
	throw new Error("Expected macOS minimum 13.0");
function verify(file) {
	execFileSync("lipo", [file, "-verify_arch", machoArch], { stdio: "pipe" });
	const loadCommands = execFileSync("otool", ["-arch", machoArch, "-l", file], {
		encoding: "utf8",
	});
	const versions = [
		...loadCommands.matchAll(
			/\bminos (\d+\.\d+(?:\.\d+)?)|cmd LC_VERSION_MIN_MACOSX\s+cmdsize \d+\s+version (\d+\.\d+(?:\.\d+)?)/g,
		),
	];
	if (!versions.length)
		throw new Error(`Missing macOS deployment target: ${file}`);
	for (const match of versions) {
		const [major, minor, patch = 0] = (match[1] || match[2])
			.split(".")
			.map(Number);
		if (major > 13 || (major === 13 && (minor > 0 || patch > 0))) {
			throw new Error(`Binary requires more than macOS 13.0: ${file}`);
		}
	}
}
verify(path.join(contents, "MacOS", plist("CFBundleExecutable")));
verify(path.join(contents, "Resources", "AudioCapture"));
verify(
	path.join(
		contents,
		"Frameworks",
		"Electron Framework.framework",
		"Versions",
		"A",
		"Electron Framework",
	),
);

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "discofish-bundle-check-"));
let addons = 0;
function walk(dir) {
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const file = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			// prebuilds ships binaries for several platforms; only the selected one loads.
			if (path.basename(dir) === "prebuilds" && entry.name !== `darwin-${arch}`)
				continue;
			walk(file);
		} else if (entry.isFile() && entry.name.endsWith(".node")) {
			verify(file);
			addons++;
		}
	}
}
try {
	asar.extractAll(path.join(contents, "Resources", "app.asar"), temp);
	const packagedRequire = createRequire(path.join(temp, "package.json"));
	for (const dependency of ["hyperdht", "z32", "opusscript", "selfsigned"]) {
		packagedRequire.resolve(dependency);
	}
	walk(temp);
	// The runtime depends on native modules (for example udx-native).
	if (addons === 0)
		throw new Error("No native addons found in the packaged app");
	console.log(
		`Verified ${arch} bundle, helper and ${addons} native addons; macOS minimum 13.0`,
	);
} finally {
	fs.rmSync(temp, { recursive: true, force: true });
}
