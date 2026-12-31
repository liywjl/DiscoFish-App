import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { type Duplex, duplexPair } from "node:stream";
import express from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import z32 from "z32";
import { createHttpApp } from "../../server/http/http-app";
import { configureRequestLimits } from "../../server/http/request-limits";
import { createTransport } from "../../server/http/transport";
import type { P2PDht, P2PDhtServer, P2PKeyPair } from "./p2p/hyperdht";
import { P2PHost } from "./p2p-host";

// Deterministic stand-in for HyperDHT.keyPair: publicKey = sha256(seed).
function fakeKeyPairFromSeed(seed: Buffer): P2PKeyPair {
	const publicKey = crypto.createHash("sha256").update(seed).digest();
	return { publicKey, secretKey: Buffer.concat([seed, publicKey]) };
}

type FakeDht = P2PDht & {
	destroyed: boolean;
	listeningKeyPair: P2PKeyPair | null;
	onconnection: ((socket: Duplex) => void) | null;
	/** Resolves when a server's close is allowed to finish. */
	closeFinishes: Promise<void>;
	/** Resolves when a server's announce is allowed to finish. */
	listenFinishes: Promise<void>;
};

function createFakeDht(): FakeDht {
	const dht: FakeDht = {
		destroyed: false,
		listeningKeyPair: null,
		onconnection: null,
		closeFinishes: Promise.resolve(),
		listenFinishes: Promise.resolve(),
		firewalled: true,
		io: { firewalled: true },
		createServer(_options, onconnection) {
			dht.onconnection = onconnection;
			const server: P2PDhtServer = {
				relayAddresses: [],
				refresh() {},
				async listen(keyPair) {
					await dht.listenFinishes;
					dht.listeningKeyPair = keyPair;
				},
				async close() {
					await dht.closeFinishes;
					dht.listeningKeyPair = null;
					dht.onconnection = null;
				},
			};
			return server;
		},
		remoteAddress: () => null,
		on() {
			return dht;
		},
		async ping(address) {
			return { to: address };
		},
		async destroy() {
			dht.destroyed = true;
		},
	};
	return dht;
}

function makeManager(configDir: string, dht: FakeDht, serverPort = 0) {
	return new P2PHost({
		serverPort,
		configDir,
		deps: {
			createDht: async () => dht,
			keyPairFromSeed: fakeKeyPairFromSeed,
		},
	});
}

describe("P2PHost", () => {
	let configDir: string;
	let dht: FakeDht;
	let manager: P2PHost | null;

	beforeEach(() => {
		configDir = fs.mkdtempSync(path.join(os.tmpdir(), "p2p-test-"));
		dht = createFakeDht();
		manager = null;
	});

	afterEach(async () => {
		await manager?.destroy();
		fs.rmSync(configDir, { recursive: true, force: true });
	});

	it("starts with host off", () => {
		manager = makeManager(configDir, dht);
		expect(manager.getStatus()).toEqual({
			host: { enabled: false, pairingCode: null, connectedPeers: 0 },
		});
	});

	// The pairing code is a durable capability and host mode restores itself at
	// launch, so "is anyone actually listening right now" has to be answerable.
	// Every peer reaches the audio server as 127.0.0.1, so it can only be
	// answered here, where the tunnelled sockets are.
	it("counts tunnelled peers, and stops counting them when they leave", async () => {
		// Somewhere for handleIncomingPeer's 127.0.0.1 dial to land.
		const sink = net.createServer((socket) => socket.resume());
		await new Promise<void>((resolve) =>
			sink.listen(0, "127.0.0.1", () => resolve()),
		);
		const port = (sink.address() as net.AddressInfo).port;

		manager = makeManager(configDir, dht, port);
		await manager.enableHost();
		expect(manager.getStatus().host.connectedPeers).toBe(0);

		const [peerA] = duplexPair();
		dht.onconnection?.(peerA);
		expect(manager.getStatus().host.connectedPeers).toBe(1);

		const [peerB] = duplexPair();
		dht.onconnection?.(peerB);
		expect(manager.getStatus().host.connectedPeers).toBe(2);

		const gone = new Promise<void>((resolve) =>
			peerA.once("close", () => resolve()),
		);
		peerA.destroy();
		await gone;
		expect(manager.getStatus().host.connectedPeers).toBe(1);

		peerB.destroy();
		await new Promise<void>((resolve) => sink.close(() => resolve()));
	});

	it("enableHost announces on a keypair and exposes the pairing code", async () => {
		manager = makeManager(configDir, dht);
		const status = await manager.enableHost();
		expect(status.host.enabled).toBe(true);
		expect(status.host.pairingCode).toBe(
			z32.encode(dht.listeningKeyPair?.publicKey as Buffer),
		);
	});

	it("keeps the same pairing code across manager restarts", async () => {
		manager = makeManager(configDir, dht);
		const first = (await manager.enableHost()).host.pairingCode;
		await manager.destroy();

		manager = makeManager(configDir, createFakeDht());
		const second = (await manager.enableHost()).host.pairingCode;
		expect(second).toBe(first);
	});

	it.skipIf(process.platform === "win32")(
		"keeps new and existing P2P seeds private to the owner",
		async () => {
			manager = makeManager(configDir, dht);
			const first = (await manager.enableHost()).host.pairingCode;
			const configPath = path.join(configDir, "p2p.json");
			expect(fs.statSync(configPath).mode & 0o777).toBe(0o600);
			await manager.destroy();

			fs.chmodSync(configPath, 0o644);
			manager = makeManager(configDir, createFakeDht());
			const second = (await manager.enableHost()).host.pairingCode;
			expect(second).toBe(first);
			expect(fs.statSync(configPath).mode & 0o777).toBe(0o600);
		},
	);

	it("resetPairingCode rotates the code and relists while hosting", async () => {
		manager = makeManager(configDir, dht);
		const first = (await manager.enableHost()).host.pairingCode;

		const status = await manager.resetPairingCode();
		expect(status.host.enabled).toBe(true);
		expect(status.host.pairingCode).not.toBe(first);
		// Now announcing on the freshly rotated key.
		expect(status.host.pairingCode).toBe(
			z32.encode(dht.listeningKeyPair?.publicKey as Buffer),
		);
	});

	it("resetPairingCode persists the new seed so the old code never returns", async () => {
		manager = makeManager(configDir, dht);
		const first = (await manager.enableHost()).host.pairingCode;
		const rotated = (await manager.resetPairingCode()).host.pairingCode;
		await manager.destroy();

		// A fresh manager reading the persisted seed derives the rotated code,
		// never the leaked original.
		manager = makeManager(configDir, createFakeDht());
		const afterRestart = (await manager.enableHost()).host.pairingCode;
		expect(afterRestart).toBe(rotated);
		expect(afterRestart).not.toBe(first);
	});

	it("resetPairingCode while not hosting leaves host off", async () => {
		manager = makeManager(configDir, dht);
		const status = await manager.resetPairingCode();
		expect(status.host.enabled).toBe(false);
		expect(status.host.pairingCode).toBeNull();
		// But the new seed is persisted for next time host mode turns on.
		const config = JSON.parse(
			fs.readFileSync(path.join(configDir, "p2p.json"), "utf8"),
		);
		expect(config.seedHex).toMatch(/^[0-9a-f]{64}$/);
	});

	it("disableHost persists off and tears down the DHT node", async () => {
		manager = makeManager(configDir, dht);
		await manager.enableHost();
		const status = await manager.disableHost();
		expect(status.host.enabled).toBe(false);
		expect(status.host.pairingCode).toBeNull();
		expect(dht.destroyed).toBe(true);

		const config = JSON.parse(
			fs.readFileSync(path.join(configDir, "p2p.json"), "utf8"),
		);
		expect(config.hostEnabled).toBe(false);
	});

	it("stays off after a restart when turned off following a failed reset", async () => {
		manager = makeManager(configDir, dht);
		await manager.enableHost();
		const { createServer } = dht;
		dht.createServer = () => {
			throw new Error("no network");
		};
		await expect(manager.resetPairingCode()).rejects.toThrow("no network");

		await manager.disableHost();

		dht.createServer = createServer;
		const config = JSON.parse(
			fs.readFileSync(path.join(configDir, "p2p.json"), "utf8"),
		);
		expect(config.hostEnabled).toBe(false);
	});

	it("does not create settings when turned off before ever being used", async () => {
		manager = makeManager(configDir, dht);

		await manager.disableHost();

		expect(fs.existsSync(path.join(configDir, "p2p.json"))).toBe(false);
	});

	it("restore re-enables host mode when it was on at last quit", async () => {
		manager = makeManager(configDir, dht);
		await manager.enableHost();
		await manager.destroy();

		const dht2 = createFakeDht();
		manager = makeManager(configDir, dht2);
		manager.restore();
		await new Promise((r) => setTimeout(r, 50));
		expect(manager.getStatus().host.enabled).toBe(true);
		expect(dht2.listeningKeyPair).not.toBeNull();
	});

	it("reads the settings file once however many times hosting changes", async () => {
		manager = makeManager(configDir, dht);
		await manager.enableHost();
		await manager.destroy();

		const configFile = path.join(configDir, "p2p.json");
		const readFile = vi.spyOn(fs, "readFileSync");
		manager = makeManager(configDir, createFakeDht());
		manager.restore();
		await manager.disableHost();
		await manager.enableHost();
		await manager.resetPairingCode();

		const configReads = readFile.mock.calls.filter(
			([file]) => file === configFile,
		);
		readFile.mockRestore();
		expect(configReads).toHaveLength(1);
	});

	it("restore is a no-op when host mode was off", async () => {
		manager = makeManager(configDir, dht);
		manager.restore();
		await new Promise((r) => setTimeout(r, 50));
		expect(manager.getStatus().host.enabled).toBe(false);
		expect(dht.listeningKeyPair).toBeNull();
	});

	it("host mode pipes incoming peers to the local audio server", async () => {
		// Real TCP echo server standing in for the audio server on 3456.
		const echo = net.createServer((sock) => sock.pipe(sock));
		await new Promise<void>((r) => echo.listen(0, "127.0.0.1", r));
		const echoPort = (echo.address() as net.AddressInfo).port;

		manager = makeManager(configDir, dht, echoPort);
		await manager.enableHost();

		// Simulate a peer connecting over the DHT: a duplex pair where what the
		// peer writes to its side arrives on the manager's side and vice versa.
		const [peerSide, managerSide] = duplexPair();
		dht.onconnection?.(managerSide);

		const received = new Promise<string>((resolve) => {
			peerSide.on("data", (chunk: Buffer) => resolve(chunk.toString()));
		});
		peerSide.write("ping-through-dht");
		expect(await received).toBe("ping-through-dht");
		echo.close();
	});

	// A server limited to one socket still sending headers, behind the audio
	// server's real transport, which hands each socket on with its first byte.
	async function startLimitedServer() {
		const answerAtOnce: http.RequestListener = (_request, response) => {
			response.end("ok");
		};
		const server = http.createServer(answerAtOnce);
		configureRequestLimits(server, answerAtOnce, {
			maxPendingHandshakes: 1,
			isTunnelled: (socket) =>
				manager?.isTunnelPort(socket.remotePort) ?? false,
		});
		const transport = createTransport({
			app: answerAtOnce,
			httpServer: server,
			handleUpgrade: (_request, socket) => socket.destroy(),
			port: 0,
			listenHost: "127.0.0.1",
			platform: process.platform,
			initialByteTimeoutMs: 5000,
			onPortInUse: () => undefined,
		});
		const port = await transport.listen();
		return { port, close: () => transport.close() };
	}

	function peerSendingUnfinishedHeaders() {
		const [peer, tunnel] = duplexPair();
		dht.onconnection?.(tunnel);
		peer.write("GET / HTTP/1.1\r\nHost: a\r\nx-partial: 1\r\n");
		return { peer, tunnel };
	}

	const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
	// A busy machine can take longer than one settle to refuse a tunnel.
	const waitUntilClosed = (tunnel: Duplex) =>
		vi.waitFor(() => expect(tunnel.destroyed).toBe(true), { timeout: 5000 });

	// Every tunnelled peer reaches the server from 127.0.0.1, like the host's own
	// window, so only this manager can tell the server which sockets are tunnels.
	it("keeps the host's window reachable however many peers hold unfinished headers", async () => {
		const server = await startLimitedServer();
		manager = makeManager(configDir, dht, server.port);
		await manager.enableHost();
		const { peer } = peerSendingUnfinishedHeaders();
		await settle();

		const hostWindow = net.connect(server.port, "127.0.0.1");
		hostWindow.on("error", () => undefined);
		hostWindow.write("GET /host HTTP/1.1\r\nHost: localhost\r\n\r\n");
		const answer = await new Promise<string>((resolve) => {
			hostWindow.once("data", (chunk: Buffer) => resolve(chunk.toString()));
			hostWindow.once("close", () => resolve("closed"));
		});
		hostWindow.destroy();
		peer.destroy();
		await server.close();

		expect(answer).toMatch(/^HTTP\/1\.1 200/);
	});

	// A page whose single request may be held, behind the real transport.
	async function startAppHoldingOneRequest() {
		const rendererDirectory = fs.mkdtempSync(
			path.join(os.tmpdir(), "discofish-p2p-page-"),
		);
		fs.writeFileSync(path.join(rendererDirectory, "index.html"), "<html>");
		fs.writeFileSync(
			path.join(rendererDirectory, "big.js"),
			Buffer.alloc(16 * 1024 * 1024),
		);
		const isTunnelled = (socket: net.Socket) =>
			manager?.isTunnelPort(socket.remotePort) ?? false;
		const { app } = createHttpApp({
			controlToken: "t".repeat(64),
			devOrigins: [],
			rendererDirectory,
			hostRoutes: [express.Router()],
			maxUnfinishedRequests: 1,
			isTunnelled,
		});
		const server = http.createServer(app);
		configureRequestLimits(server, app, { isTunnelled });
		const transport = createTransport({
			app,
			httpServer: server,
			handleUpgrade: (_request, socket) => socket.destroy(),
			port: 0,
			listenHost: "127.0.0.1",
			platform: process.platform,
			initialByteTimeoutMs: 5000,
			onPortInUse: () => undefined,
		});
		const port = await transport.listen();
		const close = async () => {
			await transport.close();
			fs.rmSync(rendererDirectory, { recursive: true, force: true });
		};
		return { port, close };
	}

	// The window's page and assets are loaded without the control token.
	it("lets the host's window load its page however many peers hold requests", async () => {
		const server = await startAppHoldingOneRequest();
		manager = makeManager(configDir, dht, server.port);
		await manager.enableHost();
		const [peer, tunnel] = duplexPair();
		dht.onconnection?.(tunnel);
		peer.pause();
		peer.write(
			`GET /big.js HTTP/1.1\r\nHost: 127.0.0.1:${server.port}\r\n\r\n`,
		);
		await settle();

		const hostWindow = net.connect(server.port, "127.0.0.1");
		hostWindow.on("error", () => undefined);
		hostWindow.write(
			`GET / HTTP/1.1\r\nHost: 127.0.0.1:${server.port}\r\n\r\n`,
		);
		const answer = await new Promise<string>((resolve) => {
			hostWindow.once("data", (chunk: Buffer) => resolve(chunk.toString()));
			hostWindow.once("close", () => resolve("closed"));
		});
		const peerStillHeld = !tunnel.destroyed;
		hostWindow.destroy();
		peer.destroy();
		await server.close();

		expect(peerStillHeld).toBe(true);
		expect(answer).toMatch(/^HTTP\/1\.1 200/);
	});

	it("still limits tunnelled peers holding requests", async () => {
		const server = await startAppHoldingOneRequest();
		manager = makeManager(configDir, dht, server.port);
		await manager.enableHost();
		const pairs = [duplexPair(), duplexPair()];
		for (const [peer, tunnel] of pairs) {
			dht.onconnection?.(tunnel);
			peer.pause();
			peer.write(
				`GET /big.js HTTP/1.1\r\nHost: 127.0.0.1:${server.port}\r\n\r\n`,
			);
			await settle();
		}

		const [[, kept], [, refused]] = pairs;
		await waitUntilClosed(refused);
		const keptOpen = !kept.destroyed;
		for (const [peer] of pairs) peer.destroy();
		await server.close();

		expect(keptOpen).toBe(true);
	});

	it("still limits tunnelled peers holding unfinished headers", async () => {
		const server = await startLimitedServer();
		manager = makeManager(configDir, dht, server.port);
		await manager.enableHost();
		const first = peerSendingUnfinishedHeaders();
		await settle();
		const second = peerSendingUnfinishedHeaders();
		await settle();

		await waitUntilClosed(second.tunnel);
		const firstOpen = !first.tunnel.destroyed;
		for (const { peer } of [first, second]) peer.destroy();
		await server.close();

		expect(firstOpen).toBe(true);
	});

	// Closing waits for the DHT to forget the old announcement. A code holder
	// opening thousands of tunnels stretched that past two minutes in a lab run.
	it.each([
		"resetPairingCode",
		"disableHost",
	] as const)("%s cuts off connected peers without waiting for the DHT", async (revoke) => {
		const sink = net.createServer((socket) => socket.resume());
		await new Promise<void>((resolve) =>
			sink.listen(0, "127.0.0.1", () => resolve()),
		);
		manager = makeManager(
			configDir,
			dht,
			(sink.address() as net.AddressInfo).port,
		);
		await manager.enableHost();
		const [peer, tunnel] = duplexPair();
		dht.onconnection?.(tunnel);
		let finishClosing: () => void = () => undefined;
		dht.closeFinishes = new Promise((resolve) => {
			finishClosing = resolve;
		});

		const revoking = manager[revoke]();
		await new Promise((resolve) => setTimeout(resolve, 50));
		const wasCutOff = tunnel.destroyed;
		finishClosing();
		await revoking;
		peer.destroy();
		await new Promise<void>((resolve) => sink.close(() => resolve()));

		expect(wasCutOff).toBe(true);
	});

	// A flood of tunnels leaves thousands of requests queued on the host's DHT,
	// and HyperDHT unannounces and announces behind them, for minutes.
	describe("with a DHT too busy to answer", () => {
		const never = new Promise<void>(() => undefined);

		function managerMovingTo(busy: FakeDht, fresh: FakeDht) {
			const dhts = [busy, fresh];
			return new P2PHost({
				serverPort: 0,
				configDir,
				deps: {
					createDht: async () => dhts.shift() ?? createFakeDht(),
					keyPairFromSeed: fakeKeyPairFromSeed,
				},
			});
		}

		async function settled<T>(action: Promise<T>) {
			vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
			try {
				await vi.advanceTimersByTimeAsync(10_000);
			} finally {
				vi.useRealTimers();
			}
			return Promise.race([
				action,
				new Promise((resolve) => setTimeout(() => resolve("pending"), 50)),
			]);
		}

		it.each([
			["unannouncing", (busy: FakeDht) => (busy.closeFinishes = never)],
			["announcing", (busy: FakeDht) => (busy.listenFinishes = never)],
		])("still gives a new code when it is stuck %s", async (_stage, stall) => {
			const busy = createFakeDht();
			const fresh = createFakeDht();
			manager = managerMovingTo(busy, fresh);
			const before = await manager.enableHost();
			stall(busy);

			const after = await settled(manager.resetPairingCode());

			expect(after).not.toBe("pending");
			expect((after as typeof before).host.pairingCode).not.toBe(
				before.host.pairingCode,
			);
			expect(fresh.listeningKeyPair).not.toBeNull();
			expect(busy.destroyed).toBe(true);
		});

		it("turns P2P off without waiting to unannounce", async () => {
			const busy = createFakeDht();
			manager = managerMovingTo(busy, createFakeDht());
			await manager.enableHost();
			busy.closeFinishes = never;

			const after = await settled(manager.disableHost());

			expect(after).not.toBe("pending");
			expect(busy.destroyed).toBe(true);
		});

		// A relaunch announces the same code, and an unannounce still on its way
		// from the quitting copy would withdraw it.
		it("quits without waiting to unannounce", async () => {
			const busy = createFakeDht();
			manager = managerMovingTo(busy, createFakeDht());
			await manager.enableHost();
			busy.closeFinishes = never;

			const quit = await settled(manager.destroy().then(() => "closed"));

			expect(quit).toBe("closed");
			expect(busy.destroyed).toBe(true);
		});
	});
});
