import { describe, expect, it } from "vitest";
import {
	clampTargetDelay,
	classifyAudioQuality,
	createRecoveryTracker,
	DEFAULT_TARGET_DELAY_SECONDS,
	getMonotonicTimelineStartTime,
	getPacketDurationSeconds,
	getPacketFrameCount,
	getQueuedBufferSeconds,
	isSyncDegraded,
	pruneRecoveryEvents,
	shouldAutoRecover,
} from "./playback-buffer";

describe("playback buffer calculations", () => {
	it("calculates frame count from interleaved samples", () => {
		expect(getPacketFrameCount(960, 2)).toBe(480);
		expect(getPacketFrameCount(961, 2)).toBe(480);
		expect(getPacketFrameCount(960, 0)).toBe(0);
	});

	it("calculates packet duration across sample rates and channels", () => {
		expect(
			getPacketDurationSeconds(960, { sampleRate: 48000, channels: 2 }),
		).toBe(0.01);
		expect(
			getPacketDurationSeconds(882, { sampleRate: 44100, channels: 2 }),
		).toBe(0.01);
		expect(
			getPacketDurationSeconds(480, { sampleRate: 48000, channels: 1 }),
		).toBe(0.01);
	});

	it("combines scheduled and pending queued duration", () => {
		const queued = getQueuedBufferSeconds(10, 11, 48000, {
			sampleRate: 48000,
			channels: 2,
		});

		expect(queued).toBe(1.5);
	});

	it("keeps timeline starts monotonic to avoid overlapping contiguous chunks", () => {
		expect(getMonotonicTimelineStartTime(10, 10.95, 11)).toBe(11);
		expect(getMonotonicTimelineStartTime(10, 11.25, 11)).toBe(11);
		expect(getMonotonicTimelineStartTime(10, 9.95, 0)).toBe(10);
	});
	it("leaves a real break in the audio on the timeline", () => {
		expect(getMonotonicTimelineStartTime(10, 11.8, 11)).toBe(11.8);
	});

	it("does not insert silence when a clock estimate advances between chunks", () => {
		let next = 11.5;
		for (let i = 0; i < 100; i++) {
			const target = next + (i % 3) * 0.001;
			const start = getMonotonicTimelineStartTime(10 + i * 0.1, target, next);
			expect(start).toBe(next);
			next = start + 0.1;
		}
	});

	it("clamps target delay to the supported 1-2 second range", () => {
		expect(clampTargetDelay(0.2)).toBe(1);
		expect(clampTargetDelay(1.5)).toBe(1.5);
		expect(clampTargetDelay(3)).toBe(2);
		expect(clampTargetDelay(Number.NaN)).toBe(DEFAULT_TARGET_DELAY_SECONDS);
	});

	it("detects degraded sync from underruns, low buffer, and jitter", () => {
		expect(
			isSyncDegraded({
				queuedSeconds: 1,
				bufferUnderruns: 0,
				recentUnderruns: 1,
				averageJitterMs: 0,
				maxJitterMs: 0,
			}),
		).toBe(true);

		expect(
			isSyncDegraded({
				queuedSeconds: 0.1,
				bufferUnderruns: 0,
				recentUnderruns: 0,
				averageJitterMs: 0,
				maxJitterMs: 0,
			}),
		).toBe(true);

		expect(
			isSyncDegraded({
				queuedSeconds: 1,
				bufferUnderruns: 0,
				recentUnderruns: 0,
				averageJitterMs: 90,
				maxJitterMs: 100,
			}),
		).toBe(true);

		expect(
			isSyncDegraded({
				queuedSeconds: 1,
				bufferUnderruns: 0,
				recentUnderruns: 0,
				averageJitterMs: 10,
				maxJitterMs: 20,
			}),
		).toBe(false);
	});

	it("classifies quality from latency metrics", () => {
		expect(classifyAudioQuality(20, 100)).toBe("good");
		expect(classifyAudioQuality(50, 100)).toBe("acceptable");
		expect(classifyAudioQuality(90, 100)).toBe("warning");
		expect(classifyAudioQuality(20, 250)).toBe("warning");
		expect(classifyAudioQuality(200, 100)).toBe("critical");
		expect(classifyAudioQuality(20, 400)).toBe("critical");
	});

	it("prunes old recovery events and triggers auto recovery after repeated recent failures", () => {
		const events = [
			{ type: "underrun" as const, atMs: 1000 },
			{ type: "timeline_miss" as const, atMs: 8500 },
			{ type: "timeline_miss" as const, atMs: 9000 },
			{ type: "underrun" as const, atMs: 9500 },
		];

		expect(pruneRecoveryEvents(events, 10000, 2000)).toHaveLength(3);
		expect(
			shouldAutoRecover({
				events,
				nowMs: 10000,
				windowMs: 2000,
				threshold: 3,
				cooldownMs: 3000,
			}),
		).toBe(true);
	});

	it("respects automatic recovery cooldown", () => {
		const events = [
			{ type: "underrun" as const, atMs: 1000 },
			{ type: "timeline_miss" as const, atMs: 1100 },
			{ type: "timeline_miss" as const, atMs: 1200 },
		];

		expect(
			shouldAutoRecover({
				events,
				nowMs: 1300,
				lastRecoveryAtMs: 1000,
				windowMs: 1000,
				threshold: 3,
				cooldownMs: 3000,
			}),
		).toBe(false);
	});
});

describe("createRecoveryTracker", () => {
	it("asks for recovery on the third failure within the window", () => {
		const recovery = createRecoveryTracker();

		expect(recovery.recordFailure("underrun", 1000)).toBe(false);
		expect(recovery.recordFailure("timeline_miss", 2000)).toBe(false);
		expect(recovery.recordFailure("underrun", 3000)).toBe(true);
		expect(recovery.recordFailure("underrun", 3100)).toBe(false);
	});

	it("forgets failures older than the window", () => {
		const recovery = createRecoveryTracker();
		recovery.recordFailure("underrun", 0);
		recovery.recordFailure("underrun", 1000);

		expect(recovery.recordFailure("underrun", 9500)).toBe(false);
	});

	it("holds off resyncs during the cooldown after a recovery", () => {
		const recovery = createRecoveryTracker();
		recovery.markRecovered(1000);

		expect(recovery.isResyncAllowed(3999)).toBe(false);
		expect(recovery.isResyncAllowed(4000)).toBe(true);

		recovery.clear();
		expect(recovery.isResyncAllowed(1001)).toBe(true);
	});
});
