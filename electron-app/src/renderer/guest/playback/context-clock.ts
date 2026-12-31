// Chromium renders a whole output buffer at once, so currentTime stands still
// between buffers and, read at any moment, lags the wall clock by up to one
// buffer: 85ms on a Linux graph with a 4096-frame quantum. Placing audio from a
// single reading lands each start a random part of a buffer off. The average lag
// over recent readings is steady.
const LAG_SMOOTHING = 0.05;
// A new, resumed or stalled context moves by more than any buffer.
const MAX_BUFFER_LAG_MS = 250;

export function createContextClock() {
	let averageLagMs: number | null = null;

	function observe(currentTime: number, nowMs: number) {
		const lagMs = nowMs - currentTime * 1000;
		if (
			averageLagMs === null ||
			Math.abs(lagMs - averageLagMs) > MAX_BUFFER_LAG_MS
		) {
			averageLagMs = lagMs;
		} else {
			averageLagMs += LAG_SMOOTHING * (lagMs - averageLagMs);
		}
		return averageLagMs;
	}

	return {
		observe,
		currentTimeAt(currentTime: number, nowMs: number) {
			return (nowMs - observe(currentTime, nowMs)) / 1000;
		},
	};
}
