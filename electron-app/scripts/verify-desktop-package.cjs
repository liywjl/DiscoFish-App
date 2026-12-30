const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createRequire } = require("node:module");
const { getCurrentFuseWire, FuseV1Options } = require("@electron/fuses");
const forgeRequire = createRequire(require.resolve("@electron-forge/core"));
const asar = forgeRequire("@electron/asar");

function verifyArchitecture(file, platform, arch) {
	const data = fs.readFileSync(file);
	if (platform === "linux") {
		assert.equal(
			data.subarray(0, 4).toString("hex"),
			"7f454c46",
			`${file}: ELF header`,
		);
		assert.equal(data[4], 2, `${file}: 64-bit ELF`);
		assert.equal(data[5], 1, `${file}: little-endian ELF`);
		assert.equal(
			data.readUInt16LE(18),
			arch === "x64" ? 62 : 183,
			`${file}: target architecture`,
		);
		return;
	}
	assert.equal(data.subarray(0, 2).toString(), "MZ", `${file}: Windows header`);
	const header = data.readUInt32LE(60);
	assert.equal(
		data.subarray(header, header + 4).toString("hex"),
		"50450000",
		`${file}: PE signature`,
	);
	assert.equal(
		data.readUInt16LE(header + 4),
		arch === "x64" ? 0x8664 : 0xaa64,
		`${file}: target architecture`,
	);
}

function verifyAddons(directory, platform, arch) {
	let count = 0;
	for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
		const file = path.join(directory, entry.name);
		if (entry.isDirectory()) {
			if (
				path.basename(directory) === "prebuilds" &&
				entry.name !== `${platform}-${arch}`
			)
				continue;
			count += verifyAddons(file, platform, arch);
		} else if (entry.isFile() && entry.name.endsWith(".node")) {
			verifyArchitecture(file, platform, arch);
			count++;
		}
	}
	return count;
}

async function main() {
	const [target, platform, arch = "x64"] = process.argv.slice(2);
	assert.ok(
		target &&
			["linux", "win32"].includes(platform) &&
			["x64", "arm64"].includes(arch),
		"Usage: node scripts/verify-desktop-package.cjs PACKAGE_DIR linux|win32 x64|arm64",
	);
	const executable = path.resolve(
		target,
		platform === "win32" ? "DiscoFish.exe" : "DiscoFish",
	);
	verifyArchitecture(executable, platform, arch);
	const fuses = await getCurrentFuseWire(executable);
	for (const key of [
		FuseV1Options.RunAsNode,
		FuseV1Options.EnableNodeOptionsEnvironmentVariable,
		FuseV1Options.EnableNodeCliInspectArguments,
	]) {
		assert.equal(fuses[key], 48, `Disabled security fuse ${key}`);
	}
	for (const key of [
		FuseV1Options.EnableCookieEncryption,
		FuseV1Options.OnlyLoadAppFromAsar,
		FuseV1Options.EnableEmbeddedAsarIntegrityValidation,
	]) {
		assert.equal(fuses[key], 49, `Enabled security fuse ${key}`);
	}
	const temporary = fs.mkdtempSync(
		path.join(os.tmpdir(), "discofish-package-check-"),
	);
	try {
		asar.extractAll(path.resolve(target, "resources/app.asar"), temporary);
		const manifest = JSON.parse(
			fs.readFileSync(path.join(temporary, "package.json"), "utf8"),
		);
		assert.equal(manifest.name, "discofish-desktop");
		for (const relative of [
			manifest.main,
			".vite/preload/preload.js",
			".vite/renderer/main_window/index.html",
			".vite/renderer/main_window/windows-audio-worklet.js",
		]) {
			assert.ok(
				fs.existsSync(path.join(temporary, relative)),
				`Packaged file: ${relative}`,
			);
		}
		const packagedRequire = createRequire(path.join(temporary, "package.json"));
		for (const dependency of ["hyperdht", "z32", "opusscript", "selfsigned"])
			packagedRequire.resolve(dependency);
		const addons = verifyAddons(temporary, platform, arch);
		assert.ok(addons > 0, "Packaged native P2P addons are present");
		console.log(
			`PASS: ${manifest.version} ${platform}/${arch}; payload, security fuses, dependencies and ${addons} native addons`,
		);
	} finally {
		fs.rmSync(temporary, { recursive: true, force: true });
	}
}

main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
