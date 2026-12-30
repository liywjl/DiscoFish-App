import { randomBytes } from "node:crypto";
import { once } from "node:events";
import net from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import WebSocket from "ws";
import { loadAudioProcessor, requireHostBuild } from "./host-build.mjs";

const legacySourceCount = 4;
const sourceRegistrationTimeoutMs = 5000;

const sharesSources = (fixture) => fixture.sourceMode === "shared";

function sourceCountFor(fixture) {
	if (!fixture.inputs) return legacySourceCount;
	const sourceGroups = sharesSources(fixture) ? 1 : fixture.channelIds.length;
	return sourceGroups * fixture.inputs;
}

function legacyStreamIds(channelIndex) {
	if (channelIndex === 2) return ["stream_3", "stream_4"];
	return [`stream_${channelIndex + 1}`];
}

function channelStreamIds(fixture, channelIndex) {
	if (!fixture.inputs) return legacyStreamIds(channelIndex);
	const sourceGroup = sharesSources(fixture) ? 0 : channelIndex;
	return Array.from(
		{ length: fixture.inputs },
		(_, input) => `stream_${sourceGroup * fixture.inputs + input + 1}`,
	);
}

function applyAdmissionOverride(admission) {
	if (!admission) return;
	const guard = requireHostBuild("main/lib/server/listener-guard");
	guard.MAX_LISTENER_CLIENTS =
		admission === "unlimited" ? Number.POSITIVE_INFINITY : admission;
}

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

function registerSources(capture, sourceCount) {
	for (let id = 1; id <= sourceCount; id++) {
		capture.send(
			JSON.stringify({
				type: "register_stream",
				streamId: `stream_${id}`,
				appPid: id,
				appName: `Synthetic ${id}`,
			}),
		);
	}
}

function addChannel(server, id, streamIds) {
	server.state.channels.set(id, {
		id,
		name: id,
		inputs: streamIds,
		streamIds,
		clients: new Set(),
	});
}

function addChannels(server, fixture) {
	for (const [index, id] of fixture.channelIds.entries())
		addChannel(server, id, channelStreamIds(fixture, index));
	for (let index = 0; index < (fixture.idleChannels ?? 0); index++)
		addChannel(server, `idle-${index}`, []);
}

async function waitForSources(server, sourceCount) {
	const deadline = Date.now() + sourceRegistrationTimeoutMs;
	while (server.state.streams.size !== sourceCount) {
		if (Date.now() > deadline)
			throw new Error("Synthetic sources failed to register");
		await sleep(10);
	}
}

export async function startSyntheticHost(fixture) {
	applyAdmissionOverride(fixture.admission);
	const { createAudioServer } = requireHostBuild("main/lib/server");
	const port = await reservePort();
	const token = randomBytes(32).toString("hex");
	const server = createAudioServer({
		port,
		controlToken: token,
		audioProcessing: loadAudioProcessor(),
	});
	const capture = await connectCaptureHelper(port, token);
	const sourceCount = sourceCountFor(fixture);
	registerSources(capture, sourceCount);
	addChannels(server, fixture);
	await waitForSources(server, sourceCount);
	const fetchMetrics = async () => {
		const response = await fetch(`http://127.0.0.1:${port}/api/host/perf`, {
			headers: { "x-control-token": token, connection: "close" },
		});
		if (!response.ok) throw new Error(`Metrics HTTP ${response.status}`);
		return response.json();
	};
	return { server, port, capture, sourceCount, fetchMetrics };
}
