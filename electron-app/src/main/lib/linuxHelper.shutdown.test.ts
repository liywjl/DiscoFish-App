// @vitest-environment node
import http from "node:http";
import type { AddressInfo } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LinuxHelperManager } from "./linuxHelper";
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
		const neverUpgrades = http.createServer().on("upgrade", () => undefined);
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
		await vi.waitFor(() =>
			expect((helper as unknown as { ws: unknown }).ws).toBeTruthy(),
		);
		helper.stop();
		await delay(50);

		process.off("uncaughtException", recordUncaught);
		neverUpgrades.closeAllConnections();
		neverUpgrades.close();
		expect(uncaught).toEqual([]);
	});
});
