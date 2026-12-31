import { randomBytes } from "node:crypto";
import { once } from "node:events";
import net from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import WebSocket from "ws";
import { requireHostBuild } from "./host-build.mjs";
import { channelIds } from "./options.mjs";

const sourceCount = 4;
const channelStreamIds = {
	"single-a": ["app_1"],
	"single-b": ["app_2"],
	mixed: ["app_3", "app_4"],
};
const sourceRegistrationTimeoutMs = 5000;

async function reservePort() {
	const reservation = net.createServer();
	reservation.listen(0, "127.0.0.1");
	await once(reservation, "listening");
	const { port } = reservation.address();
	await new Promise((resolve) => reservation.close(resolve));
	return port;
}

async function connectCaptureHelper(port, token) {
	const capture = new WebSocket(
		`ws://127.0.0.1:${port}/api/audio-input?token=${token}`,
	);
	await once(capture, "open");
	return capture;
}

function registerSources(capture) {
	for (let id = 1; id <= sourceCount; id++) {
		capture.send(
			JSON.stringify({
				type: "register_stream",
				streamId: `app_${id}`,
				appPid: id,
				appName: `Synthetic ${id}`,
			}),
		);
	}
}

function addChannels(server) {
	for (const id of channelIds) {
		const inputs = channelStreamIds[id].map((streamId) => ({
			streamId,
			name: streamId,
			pid: 0,
		}));
		server.state.channels.set(id, {
			id,
			name: id,
			theme: "disco",
			inputs,
			clients: new Set(),
		});
	}
}

async function waitForSources(server) {
	const deadline = Date.now() + sourceRegistrationTimeoutMs;
	while (server.state.streams.size !== sourceCount) {
		if (Date.now() > deadline)
			throw new Error("Synthetic sources failed to register");
		await sleep(10);
	}
}

export async function startSyntheticHost() {
	const { createAudioServer } = requireHostBuild("server/audio-server");
	const port = await reservePort();
	const token = randomBytes(32).toString("hex");
	const server = createAudioServer({ port, controlToken: token });
	const capture = await connectCaptureHelper(port, token);
	registerSources(capture);
	addChannels(server);
	await waitForSources(server);
	const fetchMetrics = async () => {
		const response = await fetch(`http://127.0.0.1:${port}/api/host/perf`, {
			headers: { "x-control-token": token, connection: "close" },
		});
		if (!response.ok) throw new Error(`Metrics HTTP ${response.status}`);
		return response.json();
	};
	return { server, port, capture, sourceCount, fetchMetrics };
}
