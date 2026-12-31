import { describe, expect, it } from "vitest";
import {
	type ClockEstimate,
	calculateTimelineTargetTime,
} from "../../../shared/timeline-clock";
import {
	createDriftControllerState,
	type DriftControllerState,
	type DriftUpdateResult,
} from "./drift-controller";
import { planTimelineChunk } from "./timeline-plan";

/**
 * Deterministic end-to-end simulations of the listener scheduling loop under
 * adverse network and clock conditions. Each chunk goes through the same
 * planner as the playback engine: compute a shared target per chunk,
 * schedule monotonically, feed the signed schedule error into the drift
 * controller, drop chunks that arrive too late, and hard-resync when the
 * controller asks for it.
 */

const PACKET_MS = 100;
const PACKET_SECONDS = PACKET_MS / 1000;
const TARGET_DELAY_SECONDS = 1.5;

const PERFECT_CLOCK: ClockEstimate = {
	serverOffsetMs: 0,
	rttMs: 5,
	clientMidpointMs: 0,
};

/** Small deterministic PRNG so jitter scenarios can never flake. */
function createPrng(seed: number) {
	let value = seed >>> 0;
	return () => {
		value = (value * 1664525 + 1013904223) >>> 0;
		return value / 0xffffffff;
	};
}

interface SimScenario {
	packets: number;
	/** Audio clock rate vs wall clock: +0.002 = audio clock runs 0.2% fast. */
	audioClockSkew?: number;
	/** Arrival delay added to packet i, in wall ms. */
	arrivalDelayMs?: (packetIndex: number) => number;
	/** Permanently jump the audio clock forward at this packet (sleep/wake). */
	clockJump?: { atPacket: number; jumpSeconds: number };
	warmupPackets?: number;
}

interface SimResult {
	hardResyncs: number;
	timelineMisses: number;
	/** Largest |smoothed error| seen after the warmup period, in ms. */
	maxAbsErrorMs: number;
	finalAbsErrorMs: number;
	engagedCorrection: boolean;
	minRate: number;
	maxRate: number;
	minRateAfterWarmup: number;
	maxRateAfterWarmup: number;
	correctingAfterWarmup: boolean;
}

function clockJumpAt(scenario: SimScenario, packetIndex: number) {
	const jump = scenario.clockJump;
	return jump?.atPacket === packetIndex ? jump.jumpSeconds : 0;
}

function recordScheduledChunk(
	result: SimResult,
	update: DriftUpdateResult,
	isWarmedUp: boolean,
) {
	const absErrorMs = Math.abs(update.smoothedErrorMs);
	if (isWarmedUp) {
		result.maxAbsErrorMs = Math.max(result.maxAbsErrorMs, absErrorMs);
		result.minRateAfterWarmup = Math.min(
			result.minRateAfterWarmup,
			update.playbackRate,
		);
		result.maxRateAfterWarmup = Math.max(
			result.maxRateAfterWarmup,
			update.playbackRate,
		);
		if (update.isCorrecting) result.correctingAfterWarmup = true;
	}
	result.finalAbsErrorMs = absErrorMs;
	if (update.isCorrecting) result.engagedCorrection = true;
	result.minRate = Math.min(result.minRate, update.playbackRate);
	result.maxRate = Math.max(result.maxRate, update.playbackRate);
}

function runSimulation(scenario: SimScenario): SimResult {
	const skew = scenario.audioClockSkew ?? 0;
	const warmupPackets = scenario.warmupPackets ?? 50;

	let driftState: DriftControllerState = createDriftControllerState();
	let nextPlayTime = 0;
	let audioClockJump = 0;

	const result: SimResult = {
		hardResyncs: 0,
		timelineMisses: 0,
		maxAbsErrorMs: 0,
		finalAbsErrorMs: 0,
		engagedCorrection: false,
		minRate: 1,
		maxRate: 1,
		minRateAfterWarmup: 1,
		maxRateAfterWarmup: 1,
		correctingAfterWarmup: false,
	};

	for (let i = 0; i < scenario.packets; i++) {
		const arrivalWallMs = i * PACKET_MS + (scenario.arrivalDelayMs?.(i) ?? 0);
		audioClockJump += clockJumpAt(scenario, i);
		const audioNow = (arrivalWallMs / 1000) * (1 + skew) + audioClockJump;
		const chunkServerTimeMs = i * PACKET_MS;

		const targetTime = calculateTimelineTargetTime({
			audioContextCurrentTime: audioNow,
			clientNowMs: arrivalWallMs,
			chunkServerTimeMs,
			clockEstimate: PERFECT_CLOCK,
			targetDelaySeconds: TARGET_DELAY_SECONDS,
		});
		if (targetTime === null) continue;

		const plan = planTimelineChunk({
			currentTime: audioNow,
			targetTime,
			nextPlayTime,
			drift: driftState,
			isResyncAllowed: true,
		});
		if (plan.kind === "late") {
			result.timelineMisses++;
			continue;
		}

		const update = plan.drift;
		driftState = update.state;

		if (plan.kind === "resync") {
			result.hardResyncs++;
			nextPlayTime = 0; // flush + rebuild around the timeline
			continue;
		}

		recordScheduledChunk(result, update, i >= warmupPackets);

		nextPlayTime = Math.max(
			nextPlayTime,
			plan.startTime + PACKET_SECONDS / update.playbackRate,
		);
	}

	return result;
}

describe("sync simulation scenarios", () => {
	it("stays locked with a perfect clock and network", () => {
		const result = runSimulation({ packets: 3000 });
		expect(result.hardResyncs).toBe(0);
		expect(result.timelineMisses).toBe(0);
		expect(result.maxAbsErrorMs).toBeLessThan(1);
		expect(result.minRate).toBe(1);
		expect(result.maxRate).toBe(1);
	});

	it("corrects a slow audio clock (0.2%) inaudibly without hard resyncs", () => {
		// 3000 packets = 5 minutes. Uncorrected, 0.2% skew would accumulate
		// ~600ms of drift; the controller must keep it bounded and small.
		const result = runSimulation({ packets: 3000, audioClockSkew: -0.002 });
		expect(result.hardResyncs).toBe(0);
		expect(result.timelineMisses).toBe(0);
		expect(result.engagedCorrection).toBe(true);
		expect(result.maxRate).toBeGreaterThan(1); // sped up to catch up
		expect(result.maxRate).toBeLessThanOrEqual(1.005); // inaudible cap
		expect(result.maxAbsErrorMs).toBeLessThan(80);
	});

	it("corrects a fast audio clock (0.2%) without hard resyncs", () => {
		const result = runSimulation({ packets: 3000, audioClockSkew: 0.002 });
		expect(result.hardResyncs).toBe(0);
		expect(result.engagedCorrection).toBe(true);
		expect(result.minRate).toBeLessThan(1); // slowed down to close gaps
		expect(result.minRate).toBeGreaterThanOrEqual(0.995);
		expect(result.maxAbsErrorMs).toBeLessThan(80);
	});

	it("settles at normal speed after a small timeline error", () => {
		const late = 0.02;
		const result = runSimulation({
			packets: 3000,
			clockJump: { atPacket: 100, jumpSeconds: late },
			warmupPackets: 1500,
		});
		expect(result.maxRateAfterWarmup).toBe(1);
		expect(result.minRateAfterWarmup).toBe(1);
		expect(result.correctingAfterWarmup).toBe(false);
	});

	it("shrugs off random arrival jitter (±60ms) with no correction churn", () => {
		const rand = createPrng(0xd15c0f15);
		const result = runSimulation({
			packets: 3000,
			arrivalDelayMs: () => rand() * 60,
		});
		expect(result.hardResyncs).toBe(0);
		expect(result.timelineMisses).toBe(0);
		// Timeline targets are derived from frame indices, not arrival times,
		// so jitter inside the buffer window must not move the schedule.
		expect(result.maxAbsErrorMs).toBeLessThan(15);
	});

	it("resumes at the timeline target after a 2s Wi-Fi stall without a resync", () => {
		// Packets emitted during the stall window all arrive in a burst when
		// the network returns: arrival is delayed until the stall ends.
		const stallStartPacket = 1000;
		const stallEndWallMs = stallStartPacket * PACKET_MS + 2000;
		const result = runSimulation({
			packets: 3000,
			arrivalDelayMs: (i) => {
				const naturalArrival = i * PACKET_MS;
				if (naturalArrival >= stallStartPacket * PACKET_MS) {
					return Math.max(0, stallEndWallMs - naturalArrival);
				}
				return 0;
			},
		});
		// Chunks older than the buffer window are dropped as late...
		expect(result.timelineMisses).toBeGreaterThan(0);
		expect(result.hardResyncs).toBe(0);
		// ...and afterwards the listener relocks tightly to the timeline.
		expect(result.finalAbsErrorMs).toBeLessThan(15);
	});

	it("follows an audio clock that jumps forward without a resync", () => {
		const result = runSimulation({
			packets: 3000,
			clockJump: { atPacket: 1500, jumpSeconds: 0.5 },
		});
		expect(result.hardResyncs).toBe(0);
		expect(result.finalAbsErrorMs).toBeLessThan(15);
	});

	it("recovers from an audio clock that jumps back with one resync", () => {
		const result = runSimulation({
			packets: 3000,
			clockJump: { atPacket: 1500, jumpSeconds: -0.5 },
		});
		expect(result.hardResyncs).toBe(1);
		expect(result.finalAbsErrorMs).toBeLessThan(15);
	});

	it("never exceeds the inaudible skew cap in any scenario", () => {
		const rand = createPrng(42);
		const scenarios: SimScenario[] = [
			{ packets: 2000, audioClockSkew: -0.004 },
			{ packets: 2000, audioClockSkew: 0.004 },
			{ packets: 2000, arrivalDelayMs: () => rand() * 120 },
		];
		for (const scenario of scenarios) {
			const result = runSimulation(scenario);
			expect(result.maxRate).toBeLessThanOrEqual(1.005);
			expect(result.minRate).toBeGreaterThanOrEqual(0.995);
		}
	});
});

const replaySeed = Number(process.env.DISCOFISH_TEST_SEED ?? 42);
if (
	!Number.isInteger(replaySeed) ||
	replaySeed < 0 ||
	replaySeed > 0xffffffff
) {
	throw new Error("DISCOFISH_TEST_SEED must be an unsigned 32-bit integer");
}

describe(`combined disruption replay (seed ${replaySeed})`, () => {
	it.each(
		Array.from({ length: 12 }, (_, index) => index),
	)("recovers with bounded rate in case %i", (index) => {
		const random = createPrng((replaySeed + index) >>> 0);
		const stallPacket = 400 + Math.floor(random() * 200);
		const stallDurationMs = 1800 + random() * 1200;
		const result = runSimulation({
			packets: 3000,
			audioClockSkew: (random() - 0.5) * 0.004,
			clockJump: { atPacket: 1800, jumpSeconds: 0.4 + random() * 0.3 },
			arrivalDelayMs: (packet) => {
				const jitterMs = random() * 60;
				if (packet < stallPacket) return jitterMs;
				return Math.max(
					jitterMs,
					stallPacket * PACKET_MS + stallDurationMs - packet * PACKET_MS,
				);
			},
		});
		expect(result.timelineMisses).toBeGreaterThan(0);
		expect(result.hardResyncs).toBeLessThanOrEqual(3);
		expect(result.minRate).toBeGreaterThanOrEqual(0.995);
		expect(result.maxRate).toBeLessThanOrEqual(1.005);
		expect(result.finalAbsErrorMs).toBeLessThan(80);
	});
});
