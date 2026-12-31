// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { P2PAddress, P2PDhtServer } from "./p2p/hyperdht";
import { P2PHost } from "./p2p-host";

function startHost(
	relayAddresses: P2PAddress[],
	ownAddress: P2PAddress | null = null,
) {
	const refresh = vi.fn();
	const server: P2PDhtServer = {
		relayAddresses,
		refresh,
		listen: async () => undefined,
		close: async () => undefined,
	};
	const manager = new P2PHost({
		serverPort: 0,
		configDir: fs.mkdtempSync(path.join(os.tmpdir(), "discofish-p2p-")),
		deps: {
			createDht: async () => ({
				createServer: () => server,
				on: () => undefined,
				remoteAddress: () => ownAddress,
				ping: async () => null,
				destroy: async () => undefined,
			}),
			keyPairFromSeed: (seed) => ({
				publicKey: crypto.createHash("sha256").update(seed).digest(),
				secretKey: seed,
			}),
		},
	});
	return { manager, refresh };
}

describe("a host started without a working upstream", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("keeps trying to announce until it has relays", async () => {
		const relayAddresses: P2PAddress[] = [];
		const { manager, refresh } = startHost(relayAddresses);
		await manager.enableHost();

		await vi.advanceTimersByTimeAsync(20_000);
		expect(refresh).toHaveBeenCalledTimes(2);

		relayAddresses.push({ host: "10.0.0.1", port: 49737 });
		await vi.advanceTimersByTimeAsync(20_000);
		expect(refresh).toHaveBeenCalledTimes(2);

		await manager.disableHost();
	});

	it("keeps trying while only its own public address is listed", async () => {
		const ownAddress = { host: "203.0.113.7", port: 49737 };
		const relayAddresses = [ownAddress];
		const { manager, refresh } = startHost(relayAddresses, ownAddress);
		await manager.enableHost();

		await vi.advanceTimersByTimeAsync(20_000);
		expect(refresh).toHaveBeenCalledTimes(2);

		relayAddresses.push({ host: "10.0.0.1", port: 49737 });
		await vi.advanceTimersByTimeAsync(20_000);
		expect(refresh).toHaveBeenCalledTimes(2);

		await manager.disableHost();
	});

	it("stops trying once the host is turned off", async () => {
		const { manager, refresh } = startHost([]);
		await manager.enableHost();
		await manager.disableHost();

		await vi.advanceTimersByTimeAsync(60_000);

		expect(refresh).not.toHaveBeenCalled();
	});
});
