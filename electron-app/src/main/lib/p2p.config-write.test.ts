// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { P2PManager } from "./p2p";

afterEach(() => {
	vi.restoreAllMocks();
});

const fakeServer = {
	relayAddresses: [],
	refresh: () => undefined,
	listen: async () => undefined,
	close: async () => undefined,
};

function createManager(configDir: string) {
	const manager = new P2PManager({
		serverPort: 0,
		configDir,
		deps: {
			createDht: async () => ({
				createServer: () => fakeServer,
				remoteAddress: () => null,
				on: () => undefined,
				destroy: async () => undefined,
			}),
			keyPairFromSeed: (seed) => ({
				publicKey: crypto.createHash("sha256").update(seed).digest(),
				secretKey: seed,
			}),
		},
	});
	manager.on("error", () => undefined);
	return manager;
}

// A write on a full disk empties the file first, then fails.
function failWritesLikeAFullDisk() {
	vi.spyOn(fs, "writeFileSync").mockImplementation((target) => {
		if (typeof target === "string") fs.closeSync(fs.openSync(target, "w"));
		throw Object.assign(new Error("no space left"), { code: "ENOSPC" });
	});
}

it("keeps the pairing code when saving settings fails", async () => {
	const configDir = fs.mkdtempSync(path.join(os.tmpdir(), "discofish-p2p-"));
	const first = createManager(configDir);
	const { host } = await first.enableHost();

	failWritesLikeAFullDisk();
	await first.disableHost();
	vi.restoreAllMocks();

	const reopened = createManager(configDir);
	const status = await reopened.enableHost();
	await reopened.disableHost();

	expect(status.host.pairingCode).toBe(host.pairingCode);
});

it("keeps the code on screen when only the first save fails", async () => {
	const configDir = fs.mkdtempSync(path.join(os.tmpdir(), "discofish-p2p-"));
	const realRename = fs.renameSync;
	const rename = vi.spyOn(fs, "renameSync").mockImplementationOnce(() => {
		rename.mockImplementation(realRename);
		throw Object.assign(new Error("in use"), { code: "EPERM" });
	});
	const first = createManager(configDir);
	const { host } = await first.enableHost();
	await first.disableHost();
	vi.restoreAllMocks();

	const reopened = createManager(configDir);
	const status = await reopened.enableHost();
	await reopened.disableHost();

	expect(status.host.pairingCode).toBe(host.pairingCode);
});

it("leaves the settings private, with nothing left behind", async () => {
	const configDir = fs.mkdtempSync(path.join(os.tmpdir(), "discofish-p2p-"));
	const manager = createManager(configDir);

	await manager.enableHost();
	await manager.disableHost();

	expect(fs.readdirSync(configDir)).toEqual(["p2p.json"]);
	const { mode } = fs.statSync(path.join(configDir, "p2p.json"));
	expect(mode & 0o777).toBe(0o600);
});

it("warns that the old code returns after a restart when a reset can't be saved", async () => {
	const configDir = fs.mkdtempSync(path.join(os.tmpdir(), "discofish-p2p-"));
	const manager = createManager(configDir);
	await manager.enableHost();
	const errors: string[] = [];
	manager.on("error", (message: string) => errors.push(message));

	failWritesLikeAFullDisk();
	await manager.resetPairingCode();
	vi.restoreAllMocks();
	await manager.disableHost();

	expect(errors.join("\n")).toMatch(
		/old code will work again after DiscoFish restarts/,
	);
});
