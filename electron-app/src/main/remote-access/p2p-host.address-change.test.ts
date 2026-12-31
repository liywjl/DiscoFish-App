import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { P2PAddress, P2PDht } from "./p2p/hyperdht";
import { P2PHost } from "./p2p-host";

afterEach(() => {
	vi.useRealTimers();
});

// A host behind a NAT whose public address the ISP changes, with nothing on
// the machine itself changing: the DHT nodes holding its announcement go on
// forwarding dials to the old address, and only a relay's reply shows the
// address the world sees now.
function createDhtBehindNat(relay: P2PAddress) {
	const publicAddress = { host: "44.88.0.2", port: 40000 };
	const refresh = vi.fn();
	const dht: P2PDht = {
		createServer() {
			return {
				relayAddresses: [relay],
				refresh,
				async listen() {},
				async close() {},
			};
		},
		remoteAddress: () => null,
		firewalled: true,
		io: { firewalled: true },
		on() {},
		async ping() {
			return { to: { ...publicAddress } };
		},
		async destroy() {},
	};
	return { dht, publicAddress, refresh };
}

it("announces again when the host's public address changes", async () => {
	vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
	const { dht, publicAddress, refresh } = createDhtBehindNat({
		host: "44.88.0.1",
		port: 4101,
	});
	const manager = new P2PHost({
		serverPort: 0,
		configDir: fs.mkdtempSync(path.join(os.tmpdir(), "p2p-address-")),
		deps: {
			createDht: async () => dht,
			keyPairFromSeed: (seed) => ({ publicKey: seed, secretKey: seed }),
		},
	});
	await manager.enableHost();

	await vi.advanceTimersByTimeAsync(60_000);
	expect(refresh).not.toHaveBeenCalled();

	publicAddress.host = "44.88.0.22";
	await vi.advanceTimersByTimeAsync(10_000);
	expect(refresh).toHaveBeenCalledTimes(1);

	await vi.advanceTimersByTimeAsync(60_000);
	expect(refresh).toHaveBeenCalledTimes(1);
	await manager.destroy();
});
