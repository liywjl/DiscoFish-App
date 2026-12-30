import { describe, expect, it } from "vitest";
import {
	calculateChunkServerTimeMs,
	calculateClockEstimate,
	calculateTimelineTargetTime,
	estimateServerTimeMs,
	selectBestClockEstimate,
} from "./timeline-clock";

describe("timeline clock calibration", () => {
	it("calculates server offset from midpoint RTT", () => {
		const estimate = calculateClockEstimate({
			clientSentAtMs: 1000,
			clientReceivedAtMs: 1020,
			serverTimeMs: 1510,
		});

		expect(estimate.rttMs).toBe(20);
		expect(estimate.clientMidpointMs).toBe(1010);
		expect(estimate.serverOffsetMs).toBe(500);
	});

	it("prefers low-RTT samples over outliers", () => {
		const estimate = selectBestClockEstimate([
			{ clientSentAtMs: 1000, clientReceivedAtMs: 1100, serverTimeMs: 1550 },
			{ clientSentAtMs: 2000, clientReceivedAtMs: 2010, serverTimeMs: 2505 },
			{ clientSentAtMs: 3000, clientReceivedAtMs: 3020, serverTimeMs: 3510 },
		]);

		expect(estimate?.rttMs).toBe(10);
		expect(estimate?.serverOffsetMs).toBe(500);
	});

	it("estimates server time from a client timestamp", () => {
		expect(
			estimateServerTimeMs(1500, {
				serverOffsetMs: 250,
				rttMs: 10,
				clientMidpointMs: 1000,
			}),
		).toBe(1750);
		expect(estimateServerTimeMs(1500, null)).toBe(null);
	});

	it("calculates audio context target time from shared timeline", () => {
		const target = calculateTimelineTargetTime({
			audioContextCurrentTime: 10,
			clientNowMs: 1000,
			chunkServerTimeMs: 1500,
			clockEstimate: {
				serverOffsetMs: 500,
				rttMs: 10,
				clientMidpointMs: 995,
			},
			targetDelaySeconds: 2,
		});

		expect(target).toBe(12);
	});

	it("derives chunk server time from frame position and timeline anchor", () => {
		expect(
			calculateChunkServerTimeMs(960, {
				firstFrameIndex: 480,
				serverTimeMs: 1000,
				sampleRate: 48000,
			}),
		).toBe(1010);
	});
});
