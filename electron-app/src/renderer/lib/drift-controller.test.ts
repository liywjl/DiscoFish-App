import { describe, expect, it } from "vitest";
import {
	createDriftControllerState,
	DEFAULT_DRIFT_CONFIG,
	type DriftControllerState,
	updateDriftController,
} from "./drift-controller";

function run(
	errors: number[],
	state: DriftControllerState = createDriftControllerState(),
) {
	let current = state;
	let last = updateDriftController(current, errors[0] ?? 0);
	for (const errorMs of errors) {
		last = updateDriftController(current, errorMs);
		current = last.state;
	}
	return last;
}

describe("drift-controller", () => {
	it("applies no correction inside the deadband", () => {
		const result = run([0, 5, -8, 10, -12]);
		expect(result.playbackRate).toBe(1);
		expect(result.isCorrecting).toBe(false);
		expect(result.shouldHardResync).toBe(false);
	});

	it("speeds up when playing late (positive error)", () => {
		const result = run(Array(20).fill(60));
		expect(result.playbackRate).toBeGreaterThan(1);
		expect(result.isCorrecting).toBe(true);
		expect(result.shouldHardResync).toBe(false);
	});

	it("slows down when running early (negative error)", () => {
		const result = run(Array(20).fill(-60));
		expect(result.playbackRate).toBeLessThan(1);
		expect(result.isCorrecting).toBe(true);
	});

	it("clamps the rate skew to ±maxRateSkew", () => {
		const fast = run(Array(30).fill(240));
		const slow = run(Array(30).fill(-240));
		expect(fast.playbackRate).toBeLessThanOrEqual(
			1 + DEFAULT_DRIFT_CONFIG.maxRateSkew,
		);
		expect(slow.playbackRate).toBeGreaterThanOrEqual(
			1 - DEFAULT_DRIFT_CONFIG.maxRateSkew,
		);
		expect(fast.playbackRate).toBeCloseTo(
			1 + DEFAULT_DRIFT_CONFIG.maxRateSkew,
			6,
		);
	});

	it("keeps correcting until the error falls below the release band (hysteresis)", () => {
		let state = createDriftControllerState();
		for (let i = 0; i < 20; i++) {
			state = updateDriftController(state, 60).state;
		}
		let result = updateDriftController(state, 10);
		expect(result.isCorrecting).toBe(true);

		// Drop fully below the release band: correction disengages.
		state = result.state;
		for (let i = 0; i < 40; i++) {
			result = updateDriftController(state, 0);
			state = result.state;
		}
		expect(result.isCorrecting).toBe(false);
		expect(result.playbackRate).toBe(1);
	});

	it("leaves a small constant error alone", () => {
		const result = run(Array(600).fill(-0.1));
		expect(result.isCorrecting).toBe(false);
		expect(result.playbackRate).toBe(1);
	});

	it("smooths the error signal so one jittery observation cannot flip the rate", () => {
		let state = createDriftControllerState();
		for (let i = 0; i < 20; i++) {
			state = updateDriftController(state, 0).state;
		}
		const result = updateDriftController(state, 200); // single outlier
		expect(result.isCorrecting).toBe(true); // EMA moved above deadband...
		expect(Math.abs(result.smoothedErrorMs)).toBeLessThan(200 * 0.5); // ...but far less than the raw spike
		expect(result.shouldHardResync).toBe(false); // one spike never hard-resyncs
	});

	it("requests a hard resync on a genuine schedule discontinuity", () => {
		// Schedule error is computed from local clocks, not packet arrival,
		// so an observation past the threshold is a real jump (sleep/wake,
		// long stall) — gradual correction would take minutes.
		const state = createDriftControllerState();
		const result = updateDriftController(state, 400);
		expect(result.shouldHardResync).toBe(true);
		// State resets after requesting a resync.
		expect(result.state.consecutiveLargeErrors).toBe(0);
		expect(result.state.smoothedErrorMs).toBe(0);
		expect(result.state.correcting).toBe(false);
	});

	it("never hard-resyncs for errors below the threshold", () => {
		let state = createDriftControllerState();
		for (let i = 0; i < 200; i++) {
			const result = updateDriftController(state, 200);
			expect(result.shouldHardResync).toBe(false);
			state = result.state;
		}
	});

	it("ignores non-finite errors", () => {
		const state = createDriftControllerState();
		const result = updateDriftController(state, Number.NaN);
		expect(result.playbackRate).toBe(1);
		expect(result.shouldHardResync).toBe(false);
		expect(result.state).toBe(state);
	});
});
