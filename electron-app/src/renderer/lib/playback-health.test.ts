import { describe, expect, it } from "vitest";
import {
	createJitterWindow,
	createPlaybackHealth,
	hasVisibleQualityChange,
	INITIAL_QUALITY_METRICS,
} from "./playback-health";

describe("createJitterWindow", () => {
	it("reports a quiet connection before any samples arrive", () => {
		expect(createJitterWindow(3).snapshot()).toEqual({
			averageJitterMs: 0,
			maxJitterMs: 0,
			quality: "good",
		});
	});

	it("forgets samples that fall out of the window", () => {
		const jitter = createJitterWindow(3);
		jitter.push(400);
		jitter.push(20);
		jitter.push(20);
		expect(jitter.snapshot().quality).toBe("critical");

		jitter.push(20);

		expect(jitter.snapshot()).toEqual({
			averageJitterMs: 20,
			maxJitterMs: 20,
			quality: "good",
		});
	});

	it("ignores non-finite samples", () => {
		const jitter = createJitterWindow(3);
		jitter.push(10);
		jitter.push(Number.NaN);

		expect(jitter.snapshot().averageJitterMs).toBe(10);
	});
});

describe("createPlaybackHealth", () => {
	it("measures how late packets arrive beyond twice their duration", () => {
		const health = createPlaybackHealth();
		health.recordPacket(0.01, 1000);
		health.recordPacket(0.01, 1020);
		health.recordPacket(0.01, 1090);

		expect(health.qualityMetrics()).toEqual({
			bufferUnderruns: 0,
			totalPacketsReceived: 3,
			averageLatencyMs: 25,
			maxLatencyMs: 50,
			quality: "good",
		});
	});

	it("counts underruns as recent until they are acknowledged", () => {
		const health = createPlaybackHealth();
		health.recordUnderrun();
		health.recordUnderrun();
		expect(health.recentUnderruns).toBe(2);

		health.acknowledgeUnderruns();
		health.recordUnderrun();

		expect(health.underruns).toBe(3);
		expect(health.recentUnderruns).toBe(1);
	});

	it("starts over on reset", () => {
		const health = createPlaybackHealth();
		health.recordPacket(0.01, 1000);
		health.recordPacket(0.01, 2000);
		health.recordUnderrun();

		health.reset();

		expect(health.qualityMetrics()).toEqual(INITIAL_QUALITY_METRICS);
	});
});

describe("hasVisibleQualityChange", () => {
	it("ignores packet counts that are not shown to listeners", () => {
		const afterMorePackets = {
			...INITIAL_QUALITY_METRICS,
			totalPacketsReceived: 40,
		};

		expect(
			hasVisibleQualityChange(INITIAL_QUALITY_METRICS, afterMorePackets),
		).toBe(false);
	});

	it("detects changed underruns and latency", () => {
		expect(
			hasVisibleQualityChange(INITIAL_QUALITY_METRICS, {
				...INITIAL_QUALITY_METRICS,
				bufferUnderruns: 1,
			}),
		).toBe(true);
		expect(
			hasVisibleQualityChange(INITIAL_QUALITY_METRICS, {
				...INITIAL_QUALITY_METRICS,
				maxLatencyMs: 90,
			}),
		).toBe(true);
	});
});

describe("createPlaybackHealth after a pause in the audio", () => {
	it("doesn't call a healthy connection unstable", () => {
		const health = createPlaybackHealth();
		let nowMs = 0;
		const receive = (gapMs: number) => {
			nowMs += gapMs;
			health.recordPacket(0.02, nowMs);
		};
		for (let packet = 0; packet < 100; packet++) receive(20);

		receive(5000);
		for (let packet = 0; packet < 90; packet++) receive(20);

		expect(health.jitter().quality).toBe("good");
	});

	it("doesn't count a mix waiting out an input that left", () => {
		const health = createPlaybackHealth();
		let nowMs = 0;
		for (let packet = 0; packet < 50; packet++) {
			nowMs += 20;
			health.recordPacket(0.02, nowMs);
		}

		nowMs += 200;
		health.recordPacket(0.02, nowMs);

		expect(health.jitter().maxJitterMs).toBe(0);
	});

	it("still counts ordinary jitter", () => {
		const health = createPlaybackHealth();
		let nowMs = 0;
		for (let packet = 0; packet < 40; packet++) {
			nowMs += packet % 2 === 0 ? 150 : 20;
			health.recordPacket(0.02, nowMs);
		}

		expect(health.jitter().averageJitterMs).toBeGreaterThan(40);
	});
});
