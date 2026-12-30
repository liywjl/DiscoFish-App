// @vitest-environment node

import { once } from "node:events";
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import HyperDHT from "hyperdht";
import { afterEach, describe, expect, it } from "vitest";
import z32 from "z32";
import { P2PManager } from "./p2p";

const require = createRequire(import.meta.url);
const createTestnet = require("hyperdht/testnet");

const cleanups: (() => Promise<void> | void)[] = [];

afterEach(async () => {
	for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

describe("a phone dialling the host again", () => {
	// A phone opens one tunnel per page request. Behind a carrier NAT each new
	// tunnel needs a holepunch, and HyperDHT allows one such punch per 20s.
	it("can reuse the path its first tunnel punched", async () => {
		const testnet = await createTestnet(3);
		cleanups.push(() => testnet.destroy());
		const audioServer = net.createServer((socket) => {
			socket.on("error", () => undefined);
			socket.write("audio");
		});
		await new Promise<void>((resolve) =>
			audioServer.listen(0, "127.0.0.1", resolve),
		);
		cleanups.push(() => {
			audioServer.close();
		});
		const manager = new P2PManager({
			serverPort: (audioServer.address() as net.AddressInfo).port,
			configDir: fs.mkdtempSync(path.join(os.tmpdir(), "discofish-p2p-")),
			deps: {
				createDht: async () => testnet.createNode(),
				keyPairFromSeed: (seed) => HyperDHT.keyPair(seed),
			},
		});
		cleanups.push(() => manager.destroy());
		const phone = testnet.createNode();
		cleanups.push(() => phone.destroy({ force: true }));

		const { host } = await manager.enableHost();
		const publicKey = z32.decode(host.pairingCode as string);
		const tunnel = phone.connect(publicKey, { reusableSocket: true });
		tunnel.on("error", () => undefined);
		cleanups.push(() => tunnel.destroy());
		await once(tunnel, "data");

		expect(phone._socketPool.routes.get(publicKey)).not.toBeNull();
	});

	// Anyone with the code can dial from a new key every time, and the host
	// never dials out, so it mustn't keep a route for every key it has seen.
	it("leaves the host holding no route once the phone's tunnels close", async () => {
		const testnet = await createTestnet(3);
		cleanups.push(() => testnet.destroy());
		const audioServer = net.createServer((socket) => {
			socket.on("error", () => undefined);
			socket.end("audio");
		});
		await new Promise<void>((resolve) =>
			audioServer.listen(0, "127.0.0.1", resolve),
		);
		cleanups.push(() => {
			audioServer.close();
		});
		let hostDht: HyperDHT | undefined;
		const manager = new P2PManager({
			serverPort: (audioServer.address() as net.AddressInfo).port,
			configDir: fs.mkdtempSync(path.join(os.tmpdir(), "discofish-p2p-")),
			deps: {
				createDht: async () => {
					hostDht = testnet.createNode();
					return hostDht;
				},
				keyPairFromSeed: (seed) => HyperDHT.keyPair(seed),
			},
		});
		cleanups.push(() => manager.destroy());
		// A phone with a public address, which the host answers on its main socket.
		const phone = testnet.createNode({ firewalled: false });
		cleanups.push(() => phone.destroy({ force: true }));
		await phone.fullyBootstrapped();

		const { host } = await manager.enableHost();
		const publicKey = z32.decode(host.pairingCode as string);
		const phoneKeys: Buffer[] = [];
		for (let i = 0; i < 6; i++) {
			const keyPair = HyperDHT.keyPair();
			phoneKeys.push(keyPair.publicKey);
			const tunnel = phone.connect(publicKey, {
				keyPair,
				reusableSocket: true,
			});
			tunnel.on("error", () => undefined);
			tunnel.on("end", () => tunnel.end());
			tunnel.resume();
			await once(tunnel, "close");
		}
		await expect.poll(() => manager.getStatus().host.connectedPeers).toBe(0);

		const routes = phoneKeys.filter((key) =>
			hostDht?._socketPool.routes.get(key),
		);
		expect(routes).toHaveLength(0);
	});

	// The server closes a page's kept-alive requests 5s after the last one, while
	// the phone's WebSocket stays open, and a reload or reconnect after that would
	// otherwise wait for a new holepunch turn.
	it("keeps the phone's path when the server finishes one of its requests", async () => {
		const testnet = await createTestnet(3);
		cleanups.push(() => testnet.destroy());
		const audioServer = net.createServer((socket) => {
			socket.on("error", () => undefined);
			socket.on("data", (data) => {
				if (String(data) === "done") socket.end("bye");
				else socket.write("audio");
			});
		});
		await new Promise<void>((resolve) =>
			audioServer.listen(0, "127.0.0.1", resolve),
		);
		cleanups.push(() => {
			audioServer.close();
		});
		const manager = new P2PManager({
			serverPort: (audioServer.address() as net.AddressInfo).port,
			configDir: fs.mkdtempSync(path.join(os.tmpdir(), "discofish-p2p-")),
			deps: {
				createDht: async () => testnet.createNode(),
				keyPairFromSeed: (seed) => HyperDHT.keyPair(seed),
			},
		});
		cleanups.push(() => manager.destroy());
		const phone = testnet.createNode();
		cleanups.push(() => phone.destroy({ force: true }));
		const { host } = await manager.enableHost();
		const publicKey = z32.decode(host.pairingCode as string);
		const dial = () => {
			const tunnel = phone.connect(publicKey, { reusableSocket: true });
			cleanups.push(() => tunnel.destroy());
			return tunnel;
		};

		const webSocket = dial();
		webSocket.on("error", () => undefined);
		webSocket.write("listen");
		await once(webSocket, "data");
		const request = dial();
		const errors: Error[] = [];
		request.on("error", (error) => errors.push(error));
		// The phone bridge ends the page's socket and closes the tunnel once the
		// page has closed it too.
		request.on("end", () => setTimeout(() => request.destroy(), 100));
		request.resume();
		request.write("done");
		await new Promise((resolve) => request.once("close", resolve));

		expect(errors.map((error) => error.message)).toEqual([]);
		expect(phone._socketPool.routes.get(publicKey)).not.toBeNull();
	});
});
