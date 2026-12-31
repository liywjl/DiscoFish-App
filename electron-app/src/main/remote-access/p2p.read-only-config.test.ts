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

// A file on a read-only mount, or owned by another user, can't be tightened.
it.skipIf(process.platform === "win32")(
	"keeps the code when the settings file's permissions can't be changed",
	async () => {
		const configDir = fs.mkdtempSync(path.join(os.tmpdir(), "discofish-p2p-"));
		const first = createManager(configDir);
		const { host } = await first.enableHost();
		await first.disableHost();
		vi.spyOn(fs, "chmodSync").mockImplementation(() => {
			throw Object.assign(new Error("read-only"), { code: "EROFS" });
		});

		const reopened = createManager(configDir);
		const status = await reopened.enableHost();
		await reopened.disableHost();

		expect(status.host.pairingCode).toBe(host.pairingCode);
	},
);
