// @vitest-environment node
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocketServer } from "ws";
import { LinuxHelperManager } from "./helper";
import { SYSTEM_AUDIO_ID } from "./input-ids";
import * as pipewire from "./pipewire";
import { fakeAudioGraph } from "./testing/captures";

afterEach(() => {
	vi.restoreAllMocks();
});

describe("PipeWire tools check", () => {
	it("checks again after a failed check", async () => {
		const check = vi
			.spyOn(pipewire, "checkPipeWireTools")
			.mockResolvedValue({ ok: false, missing: ["pw-record"] });
		const helper = new LinuxHelperManager({
			serverPort: 3456,
			controlToken: "test",
		});
		const errors: string[] = [];
		helper.on("error", (message) => errors.push(message));

		helper.start();
		await vi.waitFor(() => expect(errors).toHaveLength(1));
		await vi.waitFor(() => expect(helper.isRunning).toBe(false));
		helper.start();
		await vi.waitFor(() => expect(errors).toHaveLength(2));

		expect(check).toHaveBeenCalledTimes(2);
		helper.stop();
	});
});

describe("server reconnect", () => {
	it("lets the server restart a capture it ended when the helper dropped", async () => {
		vi.spyOn(pipewire, "checkPipeWireTools").mockResolvedValue({
			ok: true,
			missing: [],
		});
		const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
		await once(server, "listening");
		const registrations: string[] = [];
		server.on("connection", (socket) => {
			socket.on("message", (data) => {
				const message = JSON.parse(String(data));
				if (message.type === "register_stream") {
					registrations.push(message.streamId);
				}
			});
			socket.send(
				JSON.stringify({
					type: "start_capture",
					requestId: "start",
					source: {
						kind: "app",
						id: SYSTEM_AUDIO_ID,
						title: "",
						appPid: 0,
						appName: "System Audio",
					},
				}),
			);
		});
		const helper = new LinuxHelperManager({
			serverPort: (server.address() as AddressInfo).port,
			controlToken: "test",
		});
		fakeAudioGraph([]);

		try {
			helper.start();
			await vi.waitFor(() => expect(registrations).toHaveLength(1));
			for (const client of server.clients) client.terminate();
			await vi.waitFor(() => expect(registrations).toHaveLength(2), {
				timeout: 5_000,
			});
			expect(registrations).toEqual([
				`app_${SYSTEM_AUDIO_ID}`,
				`app_${SYSTEM_AUDIO_ID}`,
			]);
		} finally {
			helper.stop();
			server.close();
		}
	}, 10_000);
});
