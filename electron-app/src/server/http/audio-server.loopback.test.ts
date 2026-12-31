// @vitest-environment node
import net from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createAudioServer } from "../audio-server";
import type { ServerApi } from "../server-state";

const TOKEN = "c".repeat(64);
const isMac = process.platform === "darwin";

let server: ServerApi | undefined;
let squatter: net.Server | undefined;

afterEach(async () => {
	await server?.close();
	server = undefined;
	if (squatter) await new Promise((resolve) => squatter?.close(resolve));
	squatter = undefined;
});

function bindLoopback(port: number): Promise<net.Server> {
	return new Promise((resolve, reject) => {
		const candidate = net.createServer((socket) => socket.end("squatter"));
		candidate.once("error", reject);
		candidate.listen(port, "127.0.0.1", () => resolve(candidate));
	});
}

describe.runIf(isMac)("loopback port ownership on macOS", () => {
	it("keeps other processes from binding 127.0.0.1 on the server port", async () => {
		server = createAudioServer({ port: 0, controlToken: TOKEN });
		await server.ready;
		await expect(bindLoopback(server.state.port)).rejects.toMatchObject({
			code: "EADDRINUSE",
		});
		const response = await fetch(
			`http://127.0.0.1:${server.state.port}/api/host/streams`,
		);
		expect(response.status).toBe(403);
	});

	it("refuses to start when 127.0.0.1 on the port is already taken", async () => {
		squatter = await bindLoopback(0);
		const { port } = squatter.address() as net.AddressInfo;
		server = createAudioServer({ port, controlToken: TOKEN });
		await expect(server.ready).rejects.toMatchObject({ code: "EADDRINUSE" });
	});
});
