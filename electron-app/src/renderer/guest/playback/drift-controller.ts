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

export interface DriftControllerConfig {
	/** Errors below this are ignored entirely (no rate skew). */
	deadbandMs: number;
	/** Once correcting, keep correcting until |error| falls below this. */
	releaseBandMs: number;
	/** Maximum playback-rate deviation from 1.0 (0.005 = ±0.5%). */
	maxRateSkew: number;
	/** Horizon over which a given error would be fully corrected. */
	correctionHorizonMs: number;
	/** EMA smoothing factor for the error signal (0..1, higher = snappier). */
	smoothingAlpha: number;
	/** Instantaneous error beyond this counts toward a hard resync. */
	hardResyncThresholdMs: number;
	/**
	 * Consecutive over-threshold updates required to request a hard resync.
	 * Schedule error is computed from local clocks (not packet arrival), so
	 * a large observation is a real discontinuity, not network noise — a
	 * single one is decisive.
	 */
	hardResyncConsecutive: number;
}

export const DEFAULT_DRIFT_CONFIG: DriftControllerConfig = {
	deadbandMs: 15,
	releaseBandMs: 7.5,
	maxRateSkew: 0.005,
	correctionHorizonMs: 8000,
	smoothingAlpha: 0.2,
	hardResyncThresholdMs: 250,
	hardResyncConsecutive: 1,
};

/** Fade applied before a hard resync flush (soft dip instead of a click). */
export const RESYNC_FADE_OUT_MS = 80;
/** Fade applied when audio returns after a hard resync. */
export const RESYNC_FADE_IN_MS = 160;

export interface DriftControllerState {
	smoothedErrorMs: number;
	initialized: boolean;
	correcting: boolean;
	consecutiveLargeErrors: number;
}

export interface DriftUpdateResult {
	state: DriftControllerState;
	/** Rate to apply to newly scheduled sources (1.0 when in the deadband). */
	playbackRate: number;
	/** True when the error is too large/sustained for gradual correction. */
	shouldHardResync: boolean;
	smoothedErrorMs: number;
	isCorrecting: boolean;
}

export function createDriftControllerState(): DriftControllerState {
	return {
		smoothedErrorMs: 0,
		initialized: false,
		correcting: false,
		consecutiveLargeErrors: 0,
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
	config: DriftControllerConfig = DEFAULT_DRIFT_CONFIG,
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
			config.smoothingAlpha * (errorMs - state.smoothedErrorMs)
		: errorMs;

	const isLarge = Math.abs(errorMs) > config.hardResyncThresholdMs;
	const consecutiveLargeErrors = isLarge ? state.consecutiveLargeErrors + 1 : 0;
	const shouldHardResync =
		consecutiveLargeErrors >= config.hardResyncConsecutive;

	// Hysteresis: enter correction above the deadband, leave below the
	// release band, so the rate doesn't flap on/off at the boundary.
	const magnitude = Math.abs(smoothedErrorMs);
	const correcting = state.correcting
		? magnitude > config.releaseBandMs
		: magnitude > config.deadbandMs;

	// The error is already the running total of everything a skewed clock has
	// added, so a proportional rate drives it to zero. Integrating it again makes
	// the loop overshoot and swing the pitch between the limits indefinitely.
	const playbackRate = correcting
		? 1 +
			clamp(
				smoothedErrorMs / config.correctionHorizonMs,
				-config.maxRateSkew,
				config.maxRateSkew,
			)
		: 1;

	const nextState: DriftControllerState = {
		smoothedErrorMs: shouldHardResync ? 0 : smoothedErrorMs,
		initialized: !shouldHardResync,
		correcting: shouldHardResync ? false : correcting,
		consecutiveLargeErrors: shouldHardResync ? 0 : consecutiveLargeErrors,
	};

	return {
		state: nextState,
		playbackRate,
		shouldHardResync,
		smoothedErrorMs,
		isCorrecting: correcting,
	};
}
