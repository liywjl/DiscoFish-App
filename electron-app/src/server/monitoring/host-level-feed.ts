import type WebSocket from "ws";
import type { WebSocketServer } from "ws";
import { type AudioLevels, audioLevelsMessage } from "../../shared/host-events";
import { absorbSocketErrors } from "../http/socket-errors";
import { sendSnapshot } from "../listeners/backpressure";

const HOST_LEVEL_PUSH_INTERVAL_MS = 50;
export const METER_CHANGE_THRESHOLD = 2;

type HostLevelFeedDeps = {
	subscribers: Pick<WebSocketServer, "clients" | "on">;
	readLevels(now: number): AudioLevels;
	intervalMs?: number;
};

function isMeaningfulChange(previous: number | undefined, next: number) {
	if (previous === undefined) return true;
	const crossedSilence = (previous === 0) !== (next === 0);
	return crossedSilence || Math.abs(next - previous) >= METER_CHANGE_THRESHOLD;
}

function streamMeterChanged(
	previous: AudioLevels,
	next: AudioLevels,
	streamId: string,
) {
	const previousLevel = previous.streamLevels[streamId];
	if (isMeaningfulChange(previousLevel, next.streamLevels[streamId]))
		return true;
	const previousBands = previous.streamFrequencyBands[streamId] ?? [];
	const nextBands = next.streamFrequencyBands[streamId] ?? [];
	return nextBands.some((band, index) =>
		isMeaningfulChange(previousBands[index], band),
	);
}

export function levelsChangedMeaningfully(
	previous: AudioLevels,
	next: AudioLevels,
): boolean {
	const streamIds = Object.keys(next.streamLevels);
	const streamSetChanged =
		streamIds.length !== Object.keys(previous.streamLevels).length;
	return (
		streamSetChanged ||
		streamIds.some((streamId) => streamMeterChanged(previous, next, streamId))
	);
}

export function startHostLevelFeed({
	subscribers,
	readLevels,
	intervalMs = HOST_LEVEL_PUSH_INTERVAL_MS,
}: HostLevelFeedDeps) {
	let sampler: ReturnType<typeof setInterval> | undefined;
	let lastSent: AudioLevels | null = null;

	function sentSnapshot() {
		lastSent ??= readLevels(performance.now());
		return lastSent;
	}

	function broadcast(levels: AudioLevels) {
		lastSent = levels;
		const payload = audioLevelsMessage(levels);
		for (const client of subscribers.clients) sendSnapshot(client, payload);
	}

	function pushChangedLevels() {
		const next = readLevels(performance.now());
		if (levelsChangedMeaningfully(sentSnapshot(), next)) broadcast(next);
	}

	function stopSampling() {
		clearInterval(sampler);
		sampler = undefined;
		lastSent = null;
	}

	function unsubscribed() {
		if (subscribers.clients.size === 0) stopSampling();
	}

	subscribers.on("connection", (ws: WebSocket) => {
		absorbSocketErrors(ws);
		sendSnapshot(ws, audioLevelsMessage(sentSnapshot()));
		sampler ??= setInterval(pushChangedLevels, intervalMs);
		ws.on("close", unsubscribed);
	});

	return { stop: stopSampling };
}
