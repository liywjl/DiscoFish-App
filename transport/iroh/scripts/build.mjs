import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../", import.meta.url));
if (process.env.CARGO_BUILD_TARGET)
	throw new Error(
		"Build Iroh on the target platform without CARGO_BUILD_TARGET",
	);
const manifest = path.join(root, "transport/iroh/Cargo.toml");
const cargo = process.env.CARGO ?? "cargo";
execFileSync(
	cargo,
	["build", "--locked", "--release", "--manifest-path", manifest],
	{ stdio: "inherit" },
);
const metadata = JSON.parse(
	execFileSync(
		cargo,
		[
			"metadata",
			"--no-deps",
			"--format-version",
			"1",
			"--manifest-path",
			manifest,
		],
		{ encoding: "utf8" },
	),
);
const name =
	process.platform === "win32" ? "discofish-iroh.exe" : "discofish-iroh";
const destination = path.join(
	root,
	"electron-app/resources/iroh",
	`${process.platform}-${process.arch}`,
);
mkdirSync(destination, { recursive: true });
copyFileSync(
	path.join(metadata.target_directory, "release", name),
	path.join(destination, name),
);
chmodSync(path.join(destination, name), 0o755);
writeFileSync(
	path.join(destination, "build.json"),
	JSON.stringify({ platform: process.platform, arch: process.arch }),
);
console.log(`Iroh staged for ${process.platform}-${process.arch}`);
