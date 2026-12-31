// @vitest-environment node
import { once } from "node:events";
import { expect, it } from "vitest";
import WebSocket from "ws";
import { createAudioServer } from "../audio-server";

it("exports bounded host events without client addresses, names or credentials", async () => {
	const token = "private-control-token";
	const server = createAudioServer({
		port: 0,
		listenHost: "127.0.0.1",
		controlToken: token,
	});
	await server.ready;
	const origin = `http://127.0.0.1:${server.state.port}`;
	const helper = new WebSocket(
		`${origin.replace("http", "ws")}/api/audio-input?token=${token}`,
	);
	try {
		await once(helper, "open");
		helper.send(
			JSON.stringify({
				type: "register_stream",
				appName: "Private application name",
				appPid: 1,
				streamId: "private-stream",
			}),
		);
		expect((await fetch(`${origin}/api/host/diagnostics`)).status).toBe(403);
		const response = await fetch(`${origin}/api/host/diagnostics`, {
			headers: { "x-control-token": token },
		});
		expect(response.headers.get("cache-control")).toBe("no-store");
		const snapshot = await response.json();
		expect(
			snapshot.events.some(
				(event: { name: string }) => event.name === "helper.connected",
			),
		).toBe(true);
		expect((await fetch(`${origin}/api/host/support`)).status).toBe(403);
		const support = await fetch(`${origin}/api/host/support`, {
			headers: { "x-control-token": token },
		});
		expect(support.headers.get("cache-control")).toBe("no-store");
		const source = await support.json();
		expect(source.role).toBe("host");
		expect(source.environment.platform).toBe(process.platform);
		const exported = JSON.stringify({ snapshot, source });
		for (const secret of [
			token,
			"127.0.0.1",
			"Private application name",
			"private-stream",
		]) {
			expect(exported).not.toContain(secret);
		}
	} finally {
		helper.terminate();
		await server.close();
	}
});
