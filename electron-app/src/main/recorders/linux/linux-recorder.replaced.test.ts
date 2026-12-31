// @vitest-environment node
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, expect, it, vi } from "vitest";
import { WebSocketServer } from "ws";
import { RECORDER_REPLACED_CLOSE_CODE } from "../../../server/recorder/recorder-connection";
import { LinuxRecorder } from "./linux-recorder";
import * as pipewire from "./pipewire";

const RECONNECT_WAIT_MS = 2300;

let server: WebSocketServer | undefined;
let manager: LinuxRecorder | undefined;

afterEach(async () => {
	manager?.stop();
	for (const client of server?.clients ?? []) client.terminate();
	await new Promise((resolve) => server?.close(resolve));
	vi.restoreAllMocks();
});

async function connectionsAfterClose(closeCode: number) {
	vi.spyOn(pipewire, "checkPipeWireTools").mockResolvedValue({
		ok: true,
		missing: [],
	});
	server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
	await once(server, "listening");
	let connections = 0;
	server.on("connection", (socket) => {
		connections++;
		if (connections === 1) socket.close(closeCode, "test");
	});
	manager = new LinuxRecorder({
		serverPort: (server.address() as AddressInfo).port,
		controlToken: "token",
	});
	manager.start();
	await delay(RECONNECT_WAIT_MS + 200);
	return connections;
}

// Reconnecting would displace whatever replaced it, and each would keep replacing
// the other: it's what stopped the packaged smoke test's helper getting any audio.
it("stays away once a newer helper has replaced it", async () => {
	await expect(
		connectionsAfterClose(RECORDER_REPLACED_CLOSE_CODE),
	).resolves.toBe(1);
});

it("stays away when asked to start again, as the host's polling does", async () => {
	await connectionsAfterClose(RECORDER_REPLACED_CLOSE_CODE);
	const connectionsBefore = server?.clients.size;

	manager?.start();
	await delay(100);

	expect(server?.clients.size).toBe(connectionsBefore);
});

it("connects again after being stopped and started on purpose", async () => {
	const connections = await connectionsAfterClose(RECORDER_REPLACED_CLOSE_CODE);
	expect(connections).toBe(1);

	manager?.stop();
	manager?.start();
	await delay(200);

	expect(server?.clients.size).toBe(1);
});

it("still reconnects after any other disconnection", async () => {
	await expect(connectionsAfterClose(1011)).resolves.toBe(2);
});
