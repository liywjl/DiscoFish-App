/**
 * Gradual drift correction for shared-timeline playback.
 *
 * Instead of flushing and rebuilding the buffer whenever a listener drifts
 * from the shared timeline (audible glitch), small errors are corrected
 * inaudibly by skewing the playback rate of scheduled sources by up to
 * ±0.5%. Only large, sustained errors escalate to a hard resync, which the
 * player performs behind a short gain fade so it lands as a soft dip rather
 * than a click.
 *
 * The controller is pure and synchronous so every scenario (clock skew,
 * jitter bursts, schedule jumps) can be simulated deterministically in tests.
 */

// Errors below this are ignored entirely (no rate skew).
const DEADBAND_MS = 15;
// Once correcting, keep correcting until |error| falls below this.
const RELEASE_BAND_MS = 7.5;
// Maximum playback-rate deviation from 1.0 (±0.5%).
export const MAX_RATE_SKEW = 0.005;
// Horizon over which a given error would be fully corrected.
const CORRECTION_HORIZON_MS = 8000;
// EMA smoothing factor for the error signal (0..1, higher = snappier).
const SMOOTHING_ALPHA = 0.2;
// Schedule error is computed from local clocks (not packet arrival), so an
// error beyond this is a real discontinuity, not network noise: a single one
// is decisive.
const HARD_RESYNC_THRESHOLD_MS = 250;

/** Fade applied before a hard resync flush (soft dip instead of a click). */
export const RESYNC_FADE_OUT_MS = 80;
/** Fade applied when audio returns after a hard resync. */
export const RESYNC_FADE_IN_MS = 160;

export interface DriftControllerState {
	smoothedErrorMs: number;
	initialized: boolean;
	correcting: boolean;
}

export interface DriftUpdateResult {
	state: DriftControllerState;
	/** Rate to apply to newly scheduled sources (1.0 when in the deadband). */
	playbackRate: number;
	/** True when the error is too large for gradual correction. */
	shouldHardResync: boolean;
	smoothedErrorMs: number;
	isCorrecting: boolean;
}

export function createDriftControllerState(): DriftControllerState {
	return {
		smoothedErrorMs: 0,
		initialized: false,
		correcting: false,
	};
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

/**
 * Feed one schedule-error observation into the controller.
 *
 * @param errorMs Positive = playing later than the shared timeline (need to
 *   catch up, rate > 1). Negative = playing early (rate < 1).
 */
export function updateDriftController(
	state: DriftControllerState,
	errorMs: number,
): DriftUpdateResult {
	if (!Number.isFinite(errorMs)) {
		return {
			state,
			playbackRate: 1,
			shouldHardResync: false,
			smoothedErrorMs: state.smoothedErrorMs,
			isCorrecting: state.correcting,
		};
	}

	const smoothedErrorMs = state.initialized
		? state.smoothedErrorMs +
			SMOOTHING_ALPHA * (errorMs - state.smoothedErrorMs)
		: errorMs;

	const shouldHardResync = Math.abs(errorMs) > HARD_RESYNC_THRESHOLD_MS;

	// Hysteresis: enter correction above the deadband, leave below the
	// release band, so the rate doesn't flap on/off at the boundary.
	const magnitude = Math.abs(smoothedErrorMs);
	const correcting = state.correcting
		? magnitude > RELEASE_BAND_MS
		: magnitude > DEADBAND_MS;

	// The error is already the running total of everything a skewed clock has
	// added, so a proportional rate drives it to zero. Integrating it again makes
	// the loop overshoot and swing the pitch between the limits indefinitely.
	const playbackRate = correcting
		? 1 +
			clamp(
				smoothedErrorMs / CORRECTION_HORIZON_MS,
				-MAX_RATE_SKEW,
				MAX_RATE_SKEW,
			)
		: 1;

	const nextState: DriftControllerState = {
		smoothedErrorMs: shouldHardResync ? 0 : smoothedErrorMs,
		initialized: !shouldHardResync,
		correcting: shouldHardResync ? false : correcting,
	};

	return {
		state: nextState,
		playbackRate,
		shouldHardResync,
		smoothedErrorMs,
		isCorrecting: correcting,
	};
}
