import { EventEmitter } from "node:events";
import net from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHostRuntime } from "./host-runtime";
import type { CaptureBackend } from "./recorders";

const p2pDestroyed = vi.hoisted(() => {
	let finish = () => {};
	const finished = new Promise<void>((resolve) => {
		finish = resolve;
	});
	return { finished, finish };
});

vi.mock("./remote-access/p2p", () => ({
	P2PManager: class extends EventEmitter {
		destroy() {
			return p2pDestroyed.finished;
		}
	},
}));

function fakeCapture() {
	return Object.assign(new EventEmitter(), {
		capabilities: { macosPermissions: false, sourceKinds: [] },
		start: () => {},
		stop: () => {},
	}) as unknown as CaptureBackend;
}

function isPortFree(port: number) {
	return new Promise<boolean>((resolve) => {
		const probe = net.createServer();
		probe.once("error", () => resolve(false));
		probe.listen(port, "127.0.0.1", () => {
			probe.close(() => resolve(true));
		});
	});
}

function findFreePort() {
	return new Promise<number>((resolve) => {
		const probe = net.createServer();
		probe.listen(0, "127.0.0.1", () => {
			const { port } = probe.address() as net.AddressInfo;
			probe.close(() => resolve(port));
		});
	});
}

describe("closing the host runtime", () => {
	afterEach(() => p2pDestroyed.finish());

	it("frees the port while P2P is still waiting on the network", async () => {
		const port = await findFreePort();
		const runtime = createHostRuntime({
			port,
			controlToken: "token",
			configDirectory: "/nonexistent",
			capture: fakeCapture(),
			p2p: true,
			iroh: null,
			onError: () => {},
		});
		await runtime.server.ready;
		expect(await isPortFree(port)).toBe(false);

		const closing = runtime.close();

		await expect
			.poll(() => isPortFree(port), { timeout: 1000, interval: 50 })
			.toBe(true);
		p2pDestroyed.finish();
		await closing;
	});
});
