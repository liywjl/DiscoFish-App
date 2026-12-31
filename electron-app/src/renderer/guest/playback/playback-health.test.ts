import { describe, expect, it } from "vitest";
import { createJitterWindow, createPlaybackHealth } from "./playback-health";

describe("createJitterWindow", () => {
	it("reports a quiet connection before any samples arrive", () => {
		expect(createJitterWindow(3).snapshot()).toEqual({
			averageJitterMs: 0,
			maxJitterMs: 0,
			connectionQuality: "good",
		});
	});

	it("forgets samples that fall out of the window", () => {
		const jitter = createJitterWindow(3);
		jitter.push(400);
		jitter.push(20);
		jitter.push(20);
		expect(jitter.snapshot().connectionQuality).toBe("critical");

		jitter.push(20);

		expect(jitter.snapshot()).toEqual({
			averageJitterMs: 20,
			maxJitterMs: 20,
			connectionQuality: "good",
		});
	});

	it("classifies the connection from its jitter", () => {
		const classify = (...samples: number[]) => {
			const jitter = createJitterWindow(samples.length);
			for (const sample of samples) jitter.push(sample);
			return jitter.snapshot().connectionQuality;
		};

		expect(classify(50)).toBe("acceptable");
		expect(classify(90)).toBe("warning");
		expect(classify(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 250)).toBe("warning");
		expect(classify(200)).toBe("critical");
		expect(classify(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 400)).toBe("critical");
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

		expect(health.packetsReceived).toBe(3);
		expect(health.jitter()).toEqual({
			averageJitterMs: 25,
			maxJitterMs: 50,
			connectionQuality: "good",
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

		expect(health.packetsReceived).toBe(0);
		expect(health.underruns).toBe(0);
		expect(health.jitter()).toEqual({
			averageJitterMs: 0,
			maxJitterMs: 0,
			connectionQuality: "good",
		});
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

		expect(health.jitter().connectionQuality).toBe("good");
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
