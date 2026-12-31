import { describe, expect, it } from "vitest";
import {
	describeSyncStatus,
	isWaitingForInputs,
	playbackNotice,
	statusDotClass,
} from "./listen-status";
import type {
	AudioQualityMetrics,
	AudioSyncMetrics,
} from "./playback/useAudioPlayer";

const quality: AudioQualityMetrics = {
	bufferUnderruns: 0,
	totalPacketsReceived: 0,
	averageLatencyMs: 42,
	maxLatencyMs: 0,
	quality: "good",
};

const sync = {
	state: "playing",
	health: "healthy",
	label: "Playing",
	message: "Audio is synced.",
	canResync: true,
	isAudible: true,
	targetDelaySeconds: 1.5,
	queuedSeconds: 1.25,
	averageJitterMs: 0,
	maxJitterMs: 0,
	recentUnderruns: 0,
	isTimelineCalibrated: true,
	timelineDriftMs: 0,
	lastChunkLatenessMs: 0,
	timelineMisses: 0,
	playbackRate: 1,
	isCorrecting: false,
	scheduleErrorMs: 0,
} as AudioSyncMetrics;

describe("describeSyncStatus", () => {
	it("reports a lost connection rather than playing into silence", () => {
		expect(
			describeSyncStatus({
				status: "connecting",
				statusText: "Disconnected — reconnecting...",
				isPlaying: true,
				sync,
			}),
		).toBe("Disconnected — reconnecting...");
	});

	it("uses the connection text until playback or a pause", () => {
		const state = { status: "connected" as const, statusText: "Ready", sync };
		expect(describeSyncStatus({ ...state, isPlaying: false })).toBe("Ready");
		expect(describeSyncStatus({ ...state, isPlaying: true })).toBe("Playing");
		expect(
			describeSyncStatus({
				...state,
				isPlaying: true,
				sync: { ...sync, isCorrecting: true },
			}),
		).toBe("Playing · fine-tuning sync");
	});
});

describe("isWaitingForInputs", () => {
	const playing = {
		status: "playing" as const,
		statusText: "",
		isPlaying: true,
		sync,
	};
	const emptyChannel = { inputs: [] };

	it("is true while playing a channel with no inputs", () => {
		expect(isWaitingForInputs(playing, emptyChannel)).toBe(true);
	});

	it.each([
		["paused", { ...playing, isPlaying: false }, emptyChannel],
		["reconnecting", { ...playing, status: "connecting" }, emptyChannel],
		["hearing an input", playing, { inputs: ["Music"] }],
		["on no channel", playing, undefined],
	])("is false when %s", (_name, state, channel) => {
		expect(isWaitingForInputs(state as never, channel)).toBe(false);
	});
});

describe("statusDotClass", () => {
	it("follows sync health while playing and the connection otherwise", () => {
		const state = { status: "connecting" as const, statusText: "", sync };
		expect(statusDotClass({ ...state, isPlaying: false })).toBe("bg-amber-400");
		expect(
			statusDotClass({ ...state, status: "playing", isPlaying: true }),
		).toBe("bg-emerald-400");
	});
});

describe("playbackNotice", () => {
	it("stays quiet while playback is healthy", () => {
		expect(playbackNotice(sync, quality)).toBeNull();
	});

	it("explains buffering, calibration and unstable connections", () => {
		expect(playbackNotice({ ...sync, health: "buffering" }, quality)).toEqual({
			tone: "buffering",
			message: "Audio is synced. 1.3s ready",
		});
		expect(
			playbackNotice({ ...sync, isTimelineCalibrated: false }, quality),
		).toEqual({
			tone: "attention",
			message: "Calibrating shared playback timeline",
		});
		expect(playbackNotice(sync, { ...quality, quality: "critical" })).toEqual({
			tone: "unstable",
			message: "Connection unstable - 42ms avg jitter",
		});
	});
});

describe("statusDotClass during a lost connection", () => {
	it("shows the connection state rather than healthy playback", () => {
		expect(
			statusDotClass({
				status: "connecting",
				statusText: "Disconnected — reconnecting...",
				isPlaying: true,
				sync,
			}),
		).toBe("bg-amber-400");
	});
});
