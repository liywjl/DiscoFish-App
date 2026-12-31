// @vitest-environment node
import http from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LinuxHelperManager } from "./helper";
import * as pipewire from "./pipewire";

afterEach(() => {
	vi.restoreAllMocks();
});

describe("LinuxHelperManager shutdown", () => {
	it("does not throw when stopped during the socket handshake", async () => {
		vi.spyOn(pipewire, "checkPipeWireTools").mockResolvedValue({
			ok: true,
			missing: [],
		});
		let hasHandshakeStarted = false;
		const neverUpgrades = http.createServer().on("upgrade", () => {
			hasHandshakeStarted = true;
		});
		await new Promise<void>((resolve) =>
			neverUpgrades.listen(0, "127.0.0.1", resolve),
		);
		const uncaught: string[] = [];
		const recordUncaught = (error: Error) => uncaught.push(error.message);
		process.on("uncaughtException", recordUncaught);
		const helper = new LinuxHelperManager({
			serverPort: (neverUpgrades.address() as AddressInfo).port,
			controlToken: "token",
		});

		helper.start();
		await vi.waitFor(() => expect(hasHandshakeStarted).toBe(true));
		helper.stop();
		await delay(50);

		process.off("uncaughtException", recordUncaught);
		neverUpgrades.closeAllConnections();
		neverUpgrades.close();
		expect(uncaught).toEqual([]);
	});
});
