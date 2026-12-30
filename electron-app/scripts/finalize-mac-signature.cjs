const { execFileSync } = require("node:child_process");

function finalizeMacSignature(appPath, signed, run = execFileSync) {
	if (!signed) {
		// Packager changes bundle metadata after the fuses plugin repairs its signature.
		run(
			"codesign",
			[
				"--sign",
				"-",
				"--force",
				"--preserve-metadata=entitlements,requirements,flags,runtime",
				"--deep",
				appPath,
			],
			{ stdio: "inherit" },
		);
	}
	// Never replace a configured release signature with an ad-hoc signature.
	run("codesign", ["--verify", "--deep", "--strict", appPath], {
		stdio: "inherit",
	});
}

module.exports = { finalizeMacSignature };
