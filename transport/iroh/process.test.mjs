import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { resolveIrohBinary } from "./process.mjs";

const executable =
	process.platform === "win32" ? "discofish-iroh.exe" : "discofish-iroh";

describe("Iroh binary resolution", () => {
	let directory;
	let override;
	let bundled;
	let previousOverride;

	beforeEach(() => {
		directory = fs.mkdtempSync(path.join(os.tmpdir(), "iroh-binary-"));
		override = path.join(directory, "override-iroh");
		fs.writeFileSync(override, "");
		const platformDirectory = path.join(
			directory,
			"resources",
			"iroh",
			`${process.platform}-${process.arch}`,
		);
		fs.mkdirSync(platformDirectory, { recursive: true });
		bundled = path.join(platformDirectory, executable);
		fs.writeFileSync(bundled, "");
		previousOverride = process.env.DISCOFISH_IROH_BINARY;
		process.env.DISCOFISH_IROH_BINARY = override;
	});

	afterEach(() => {
		if (previousOverride === undefined)
			delete process.env.DISCOFISH_IROH_BINARY;
		else process.env.DISCOFISH_IROH_BINARY = previousOverride;
		fs.rmSync(directory, { recursive: true, force: true });
	});

	it("lets a source checkout choose a developer build", () => {
		assert.equal(resolveIrohBinary(directory), override);
	});

	it("ignores the environment override in a packaged app", () => {
		const resourcesPath = path.join(directory, "resources");
		assert.equal(
			resolveIrohBinary(directory, { resourcesPath, isPackaged: true }),
			bundled,
		);
	});

	it("finds nothing when no binary is staged", () => {
		delete process.env.DISCOFISH_IROH_BINARY;
		fs.rmSync(bundled);
		assert.equal(resolveIrohBinary(directory), null);
	});
});
