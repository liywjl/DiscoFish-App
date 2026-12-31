import { once } from "node:events";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { HelperFrameKind } from "@discofish/protocol";
import WebSocket from "ws";

const require = createRequire(import.meta.url);
const {
	createAudioServer,
} = require("../../electron-app/dist/main/server/audio-server");
const rendererDirectory = fileURLToPath(
	new URL("../../electron-app/.vite/renderer/main_window", import.meta.url),
);

async function main() {
	const token = process.env.DISCOFISH_LAB_TOKEN;
	if (!token)
		throw new Error("The browser lab requires a per-run control token");
	const server = createAudioServer({
		port: Number(process.env.DISCOFISH_LAB_PORT || 3477),
		listenHost: "127.0.0.1",
		controlToken: token,
		rendererDirectory,
	});
	await server.ready;
	const helper = new WebSocket(
		`ws://127.0.0.1:${server.state.port}/api/audio-input?token=${token}`,
	);
	helper.on("error", () => {});
	await once(helper, "open");
	for (const id of [1, 2]) {
		helper.send(
			JSON.stringify({
				type: "register_stream",
				streamId: `app_${id}`,
				appPid: id,
				appName: `Fixture ${id}`,
			}),
		);
		server.state.channels.set(`lab-${id}`, {
			id: `lab-${id}`,
			name: `Tone ${id}`,
			theme: "disco",
			inputs: [{ streamId: `app_${id}`, name: `Fixture ${id}`, pid: id }],
			clients: new Set(),
		});
	}
	let frame = 0;
	const feed = setInterval(() => {
		if (helper.readyState !== WebSocket.OPEN) return;
		for (const id of [1, 2]) {
			const packet = Buffer.alloc(8 + 960 * 8);
			packet.writeUInt32LE(HelperFrameKind.app, 0);
			packet.writeUInt32LE(id, 4);
			for (let index = 0; index < 960; index++) {
				const sample =
					0.15 * Math.sin((2 * Math.PI * (440 * id) * (frame + index)) / 48000);
				packet.writeFloatLE(sample, 8 + index * 8);
				packet.writeFloatLE(sample, 12 + index * 8);
			}
			helper.send(packet);
		}
		frame += 960;
	}, 20);
	let stopping = false;
	async function stop() {
		if (stopping) return;
		stopping = true;
		clearInterval(feed);
		helper.terminate();
		await server.close();
	}
	process.on("SIGTERM", () => void stop());
	process.on("SIGINT", () => void stop());
	console.log("Synthetic browser lab ready on loopback");
}
main().catch((error) => {
	console.error(error);
	process.exitCode = 1;
});
