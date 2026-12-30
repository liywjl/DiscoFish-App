import { describe, expect, it, vi } from "vitest";
import { createPlaybackHealth } from "./playback-health";
import {
	type AudioSyncMetrics,
	createSyncReporter,
	isSyncPublishDue,
	SYNC_METRICS_PUBLISH_INTERVAL_MS,
	shouldPublishSyncMetrics,
} from "./sync-reporter";

const playing: AudioSyncMetrics = {
	state: "playing",
	health: "healthy",
	label: "Playing",
	message: "Audio is synced.",
	canResync: true,
	isAudible: true,
	targetDelaySeconds: 1.5,
	queuedSeconds: 1.5,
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
};

describe("shouldPublishSyncMetrics", () => {
	it("skips identical snapshots", () => {
		expect(shouldPublishSyncMetrics(playing, { ...playing }, 10_000)).toBe(
			false,
		);
	});

	it("publishes status changes immediately", () => {
		const buffering = { ...playing, state: "buffering" as const };
		expect(shouldPublishSyncMetrics(playing, buffering, 0)).toBe(true);
	});

	it("throttles metric-only changes", () => {
		const drifted = { ...playing, queuedSeconds: 1.42, timelineDriftMs: 3 };
		expect(shouldPublishSyncMetrics(playing, drifted, 16)).toBe(false);
		expect(
			shouldPublishSyncMetrics(
				playing,
				drifted,
				SYNC_METRICS_PUBLISH_INTERVAL_MS,
			),
		).toBe(true);
	});
});

describe("isSyncPublishDue", () => {
	it("is due immediately for status changes", () => {
		const recovering = { ...playing, state: "recovering" as const };
		expect(isSyncPublishDue(playing, recovering, 0)).toBe(true);
	});

	it("waits for the publish interval when only metrics may have moved", () => {
		expect(isSyncPublishDue(playing, playing, 16)).toBe(false);
		expect(
			isSyncPublishDue(playing, playing, SYNC_METRICS_PUBLISH_INTERVAL_MS),
		).toBe(true);
	});
});

describe("createSyncReporter", () => {
	function createReporter() {
		let nowMs = 0;
		const publish = vi.fn();
		const readings = {
			driftMs: 0,
			lastChunkLatenessMs: 0,
			misses: 0,
			playbackRate: 1,
			isCorrecting: false,
			scheduleErrorMs: 0,
		};
		const reporter = createSyncReporter({
			health: createPlaybackHealth(),
			timeline: () => readings,
			isTimelineCalibrated: () => true,
			publish,
			now: () => nowMs,
		});
		return {
			reporter,
			publish,
			readings,
			advance(ms: number) {
				nowMs += ms;
			},
		};
	}

	it("publishes state changes straight away", () => {
		const { reporter, publish } = createReporter();

		reporter.transition({ type: "play" }, 0);
		reporter.transition(
			{ type: "buffer", queuedSeconds: 1.6, targetSeconds: 1.5 },
			1.6,
		);

		expect(reporter.state).toBe("playing");
		expect(publish).toHaveBeenCalledTimes(2);
		expect(publish).toHaveBeenLastCalledWith(
			expect.objectContaining({
				state: "playing",
				queuedSeconds: 1.6,
				isTimelineCalibrated: true,
			}),
		);
	});

	it("holds metric-only changes until the publish interval passes", () => {
		const { reporter, publish, readings, advance } = createReporter();
		reporter.update("playing", 1.5);
		publish.mockClear();

		readings.driftMs = 12;
		reporter.update("playing", 1.4);
		expect(publish).not.toHaveBeenCalled();

		advance(SYNC_METRICS_PUBLISH_INTERVAL_MS);
		reporter.update("playing", 1.4);
		expect(publish).toHaveBeenCalledWith(
			expect.objectContaining({ queuedSeconds: 1.4, timelineDriftMs: 12 }),
		);
	});
});
