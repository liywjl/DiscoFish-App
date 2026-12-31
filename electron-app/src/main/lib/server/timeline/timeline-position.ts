import { isGap, isRealTimePace, packetMs } from "../arrival-pace";
import { SAMPLE_RATE } from "../audio-config";

export type TimelineClaim = {
	firstFrameIndex: number;
	serverTimeMs: number;
};

const MAX_LATENESS_MS = 100;
// A pause leaves a hole that frames can't fill, so the whole lateness is skipped.
// Slow drift has no such hole: skipping 100ms would make one for every listener,
// so it moves on by less than listeners' drift correction will notice.
const DRIFT_STEP_MS = 10;

// Every listener converts a frame index to a time from the first packet it
// sees, so one timeline must map each index to one time, whoever is listening
// and however long ago they joined. Time that passes without frames (a paused
// capture, no subscribers, a slow sample clock) therefore moves the index on.
export class TimelinePosition {
	private nextFrame = 0;
	private lastClaimAtMs: number;
	private lastClaimFrames = 0;
	private wasLate = false;
	private sawGap = false;

	constructor(private readonly originMs: number) {
		this.lastClaimAtMs = originMs;
	}

	// Whether the next packet could be a pause's first or a stall's backlog. Only
	// the packet after it can tell, so callers hold this one until it arrives.
	startsAfterGap(nowMs: number): boolean {
		if (this.wasLate) return false;
		return this.latenessMs(nowMs) > MAX_LATENESS_MS && this.followsGap(nowMs);
	}

	claim(frameCount: number, nowMs: number): TimelineClaim {
		this.skipFramesThatNeverCame(nowMs);
		return this.claimNextFrames(frameCount, nowMs);
	}

	claimAfterPause(frameCount: number, nowMs: number): TimelineClaim {
		this.skip(Math.max(0, this.latenessMs(nowMs)));
		return this.claimNextFrames(frameCount, nowMs);
	}

	private timeOfNextFrameMs(): number {
		return this.originMs + packetMs(this.nextFrame);
	}

	private latenessMs(nowMs: number): number {
		return nowMs - this.timeOfNextFrameMs();
	}

	private followsGap(nowMs: number): boolean {
		return isGap(nowMs - this.lastClaimAtMs, packetMs(this.lastClaimFrames));
	}

	private skip(ms: number) {
		this.nextFrame += Math.round((ms / 1000) * SAMPLE_RATE);
		this.noteOnTime();
	}

	private noteOnTime() {
		this.wasLate = false;
		this.sawGap = false;
	}

	private skipFramesThatNeverCame(nowMs: number) {
		const latenessMs = this.latenessMs(nowMs);
		if (latenessMs <= MAX_LATENESS_MS) {
			this.noteOnTime();
			return;
		}
		if (this.followsGap(nowMs)) this.sawGap = true;
		const arrivesInRealTime = isRealTimePace(
			this.lastClaimAtMs,
			this.lastClaimFrames,
			nowMs,
		);
		if (this.wasLate && arrivesInRealTime) {
			this.skip(this.sawGap ? latenessMs : DRIFT_STEP_MS);
			return;
		}
		this.wasLate = true;
	}

	private claimNextFrames(frameCount: number, nowMs: number): TimelineClaim {
		const claim = {
			firstFrameIndex: this.nextFrame,
			serverTimeMs: this.timeOfNextFrameMs(),
		};
		const claimedFrames = Math.max(0, frameCount);
		this.nextFrame += claimedFrames;
		this.lastClaimAtMs = nowMs;
		this.lastClaimFrames = claimedFrames;
		return claim;
	}
}
