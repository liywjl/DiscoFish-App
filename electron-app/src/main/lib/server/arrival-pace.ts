import { SAMPLE_RATE } from "./audio-config";

// More silence than this beyond an input's normal pace is a gap: the music
// paused, or the host stalled and its audio is still waiting.
const GAP_MS = 50;
// The capture helper hands audio to the server over a local socket, so a packet
// it sent just before the host stalled arrives on its own, a few milliseconds
// ahead of the audio that waited. Short enough that a player resuming at
// real-time pace delivers too little in the meantime to look like a backlog, and
// a large-quantum recorder's next period comes about 21ms after the last.
export const BACKLOG_FOLLOWS_WITHIN_MS = 15;
// Enough of the latest bursts to have seen a recorder's whole period however the
// packets fall across periods.
const RECENT_BURSTS = 8;

type Arrival = {
	isRealTimePace: boolean;
	followsGap: boolean;
};

export function packetMs(frameCount: number): number {
	return (frameCount / SAMPLE_RATE) * 1000;
}

export function isGap(silenceMs: number, expectedMs: number): boolean {
	return silenceMs > expectedMs + GAP_MS;
}

// A stalled host delivers its backlog in a burst and catches up by itself. Late
// packets still arriving at about real-time pace mean those frames never came.
export function isRealTimePace(
	previousAtMs: number,
	previousFrames: number,
	nowMs: number,
): boolean {
	return nowMs - previousAtMs >= packetMs(previousFrames) / 2;
}

// A recorder hands over each period at once, so packets in steady flow arrive in
// bursts as large as its period: nine packets every 171ms with an 8192-frame
// quantum. Waiting that long is its normal pace, not a pause.
export class ArrivalPace {
	private lastFrames = 0;
	private burstFrames = 0;
	private readonly recentBurstFrames: number[] = [];

	constructor(private lastAtMs: number) {}

	get recorderPeriodMs(): number {
		return packetMs(Math.max(this.burstFrames, ...this.recentBurstFrames));
	}

	note(frameCount: number, nowMs: number): Arrival {
		const silenceMs = nowMs - this.lastAtMs;
		const startsBurst = isRealTimePace(this.lastAtMs, this.lastFrames, nowMs);
		if (startsBurst) this.finishBurst();
		this.burstFrames += frameCount;
		this.lastAtMs = nowMs;
		this.lastFrames = frameCount;
		return {
			isRealTimePace: startsBurst,
			followsGap: isGap(silenceMs, this.recorderPeriodMs),
		};
	}

	private finishBurst() {
		if (this.burstFrames === 0) return;
		this.recentBurstFrames.push(this.burstFrames);
		if (this.recentBurstFrames.length > RECENT_BURSTS)
			this.recentBurstFrames.shift();
		this.burstFrames = 0;
	}
}
