import { once } from "node:events";
import WebSocket from "ws";
import { requireHostBuild } from "./host-build.mjs";

const { decodeTimelineAudioPacket } = requireHostBuild(
	"shared/timeline-protocol",
);
const connectionBatchSize = 25;
const subscriptionTimeoutMs = 10000;
const stallThresholdMs = 250;

export function createListenerRecord({ id, slow, channelId, codec }) {
	return {
		id,
		slow,
		channelId,
		codec,
		subscriptions: 0,
		transitions: [],
		audioPackets: 0,
		opusPackets: 0,
		pcmPackets: 0,
		audioFrames: 0,
		audioBytes: 0,
		timelineGaps: 0,
		invalidPackets: 0,
		unexpectedCloses: 0,
		errors: 0,
		maxArrivalGapMs: 0,
		arrivalGapsOver250Ms: 0,
	};
}

export function reportableRecord({
	ws,
	nextFrame,
	lastArrival,
	pendingTransition,
	...record
}) {
	return record;
}

function resetTimeline(record) {
	record.nextFrame = null;
	record.lastArrival = 0;
}

function markSubscribed(record) {
	record.subscriptions++;
	if (record.pendingTransition)
		record.pendingTransition.subscriptionMs =
			performance.now() - record.pendingTransition.startedAt;
	resetTimeline(record);
}

function completeTransition(record, now) {
	if (record.pendingTransition?.subscriptionMs === undefined) return;
	const { kind, startedAt, subscriptionMs } = record.pendingTransition;
	record.transitions.push({
		kind,
		subscriptionMs,
		firstAudioMs: now - startedAt,
	});
	record.pendingTransition = null;
}

function recordArrival(record, now) {
	if (record.lastArrival) {
		const gap = now - record.lastArrival;
		record.maxArrivalGapMs = Math.max(record.maxArrivalGapMs, gap);
		if (gap > stallThresholdMs) record.arrivalGapsOver250Ms++;
	}
	record.lastArrival = now;
}

function recordTimeline(record, metadata, byteLength) {
	const discontinuity =
		record.nextFrame !== null && metadata.firstFrameIndex !== record.nextFrame;
	if (discontinuity) record.timelineGaps++;
	record.nextFrame = metadata.firstFrameIndex + metadata.frameCount;
	record.audioFrames += metadata.frameCount;
	record.audioPackets++;
	record.audioBytes += byteLength;
	if (metadata.codec === "opus") record.opusPackets++;
	else record.pcmPackets++;
}

async function inBatches(count, connectOne) {
	for (let offset = 0; offset < count; offset += connectionBatchSize) {
		const end = Math.min(count, offset + connectionBatchSize);
		const batch = [];
		for (let index = offset; index < end; index++)
			batch.push(connectOne(index));
		await Promise.all(batch);
	}
}

export class ListenerFleet {
	records = [];
	#idleSockets = [];
	#bridges = [];
	#expectedClosures = new Set();
	#subscriptionWaiters = new Map();
	#ready;
	#url;
	#transport;
	#delivery;
	#isStopping;

	constructor({ ready, transport, delivery, isStopping }) {
		this.#ready = ready;
		this.#url = `ws://127.0.0.1:${ready.port}/api/stream-ws`;
		this.#transport = transport;
		this.#delivery = delivery;
		this.#isStopping = isStopping;
	}

	openIdleListeners(count) {
		return inBatches(count, async () => {
			const socket = new WebSocket(this.#url);
			this.#idleSockets.push(socket);
			await once(socket, "open");
		});
	}

	connectListeners(count, recordFor) {
		return inBatches(count, (id) => {
			const record = recordFor(id);
			this.records.push(record);
			return this.connect(record);
		});
	}

	subscribe(record) {
		resetTimeline(record);
		record.ws.send(
			JSON.stringify({
				type: "subscribe",
				channelId: record.channelId,
				codecs: [record.codec, "pcm"],
			}),
		);
	}

	async connect(record) {
		const ws = new WebSocket(await this.#listenerUrl(record));
		record.ws = ws;
		resetTimeline(record);
		const subscription = this.#awaitSubscription(record);
		ws.on("error", () => {
			if (this.#isUnexpected(ws)) record.errors++;
		});
		ws.on("close", () => {
			if (this.#isUnexpected(ws)) record.unexpectedCloses++;
		});
		ws.on("message", (data, binary) => {
			if (binary) this.#receiveAudio(record, data);
			else this.#receiveControl(record, data);
		});
		await subscription;
	}

	pause(records) {
		for (const record of records) {
			this.#expectedClosures.add(record.ws);
			record.ws.pause();
		}
	}

	switchChannels(records, channelIds) {
		for (const record of records) {
			record.pendingTransition = {
				kind: "channel-change",
				startedAt: performance.now(),
			};
			const next =
				(channelIds.indexOf(record.channelId) + 1) % channelIds.length;
			record.channelId = channelIds[next];
			this.subscribe(record);
		}
	}

	reconnect(records) {
		return Promise.all(
			records.map(async (record) => {
				record.pendingTransition = {
					kind: "reconnect",
					startedAt: performance.now(),
				};
				this.#expectedClosures.add(record.ws);
				const closed = once(record.ws, "close");
				record.ws.close();
				await closed;
				await this.connect(record);
			}),
		);
	}

	async close() {
		for (const record of this.records) record.ws?.terminate();
		for (const socket of this.#idleSockets) socket.terminate();
		await Promise.all(this.#bridges.map((bridge) => bridge.close()));
	}

	#isUnexpected(ws) {
		return !this.#isStopping() && !this.#expectedClosures.has(ws);
	}

	async #listenerUrl(record) {
		if (!this.#transport.openBridge) return this.#url;
		if (!record.bridgePort) {
			const bridge = await this.#transport.openBridge();
			this.#bridges.push(bridge);
			record.bridgePort = bridge.port;
		}
		return `ws://127.0.0.1:${record.bridgePort}/api/stream-ws`;
	}

	#awaitSubscription(record) {
		return new Promise((resolve, reject) => {
			const timeout = setTimeout(
				() => reject(new Error(`Client ${record.id} subscription timed out`)),
				subscriptionTimeoutMs,
			);
			this.#subscriptionWaiters.set(record, () => {
				clearTimeout(timeout);
				resolve();
			});
			record.ws.once("error", (error) => {
				clearTimeout(timeout);
				reject(error);
			});
			record.ws.on("open", () => this.subscribe(record));
		});
	}

	#receiveControl(record, data) {
		const message = JSON.parse(data.toString());
		if (message.type !== "subscribed") return;
		markSubscribed(record);
		this.#subscriptionWaiters.get(record)();
	}

	#receiveAudio(record, data) {
		const packet = decodeTimelineAudioPacket(data);
		if (!packet) {
			record.invalidPackets++;
			return;
		}
		const { metadata } = packet;
		if (metadata.timelineId !== record.channelId) return;
		const now = performance.now();
		if (!record.slow) this.#delivery.record(this.#deliveryMs(metadata, now));
		completeTransition(record, now);
		recordArrival(record, now);
		recordTimeline(record, metadata, data.length);
	}

	#deliveryMs(metadata, now) {
		const receivedAt = performance.timeOrigin + now;
		const sentAt = this.#ready.hostTimeOrigin + metadata.serverTimeMs;
		return receivedAt - sentAt;
	}
}
