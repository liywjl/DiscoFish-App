import type { TimelineKind } from "../../../../shared/timeline-protocol";
import {
	ArrivalPace,
	BACKLOG_FOLLOWS_WITHIN_MS,
	isRealTimePace,
	packetMs,
} from "../arrival-pace";
import { type TimelineClaim, TimelinePosition } from "./timeline-position";

// A stall long enough to leave a gap leaves at least this much audio waiting,
// and more than one recorder period. A pause's first period can be several
// packets at once: three with a 2048-frame quantum, nine with 8192.
const MIN_STALL_BACKLOG_MS = 70;

type TimelinePacket = {
	frameCount: number;
	arrivedAtMs: number;
	deliver(claim: TimelineClaim): void;
};

type HeldBurst = {
	packets: TimelinePacket[];
	timer: NodeJS.Timeout;
};

export function getTimelineKey(kind: TimelineKind, id: string): string {
	return `${kind}:${id}`;
}

// Gives each packet its place in time. The first packet after a gap starts
// either a pause's new audio or a stall's backlog. A backlog follows it in a
// burst and carries on where the timeline stopped; a pause's first recorder
// period is no larger than the bursts before the gap, and belongs on the wall
// clock.
export class Timeline {
	private readonly position: TimelinePosition;
	private readonly pace: ArrivalPace;
	private held: HeldBurst | null = null;

	constructor(startMs: number) {
		this.position = new TimelinePosition(startMs);
		this.pace = new ArrivalPace(startMs);
	}

	add(packet: TimelinePacket) {
		if (this.held && isPartOfBurst(this.held, packet.arrivedAtMs)) {
			this.held.packets.push(packet);
			return;
		}
		this.releaseHeld();
		if (this.position.startsAfterGap(packet.arrivedAtMs)) {
			this.hold(packet);
			return;
		}
		this.place(packet, packet.arrivedAtMs);
		this.pace.note(packet.frameCount, packet.arrivedAtMs);
	}

	stop() {
		clearTimeout(this.held?.timer);
		this.held = null;
	}

	private hold(packet: TimelinePacket) {
		const timer = setTimeout(
			() => this.releaseHeld(),
			packetMs(packet.frameCount),
		);
		timer.unref();
		this.held = { packets: [packet], timer };
	}

	private releaseHeld() {
		const packets = this.held?.packets;
		this.stop();
		if (!packets) return;
		if (this.isStallBacklog(packets)) this.continueWith(packets);
		else this.resumeWith(packets);
	}

	private isStallBacklog(packets: TimelinePacket[]): boolean {
		const heldMs = packetMs(
			packets.reduce((frames, packet) => frames + packet.frameCount, 0),
		);
		return (
			heldMs >= MIN_STALL_BACKLOG_MS && heldMs > this.pace.recorderPeriodMs
		);
	}

	// A packet the helper sent just before the stall arrives ahead of the rest,
	// but it belongs to the same backlog.
	private continueWith(packets: TimelinePacket[]) {
		const backlogArrivedAtMs = packets[packets.length - 1].arrivedAtMs;
		for (const packet of packets) this.place(packet, backlogArrivedAtMs);
	}

	private resumeWith([first, ...rest]: TimelinePacket[]) {
		first.deliver(
			this.position.claimAfterPause(first.frameCount, first.arrivedAtMs),
		);
		for (const packet of rest) this.place(packet, packet.arrivedAtMs);
	}

	private place(packet: TimelinePacket, arrivedAtMs: number) {
		packet.deliver(this.position.claim(packet.frameCount, arrivedAtMs));
	}
}

// A pause's first recorder period comes within one packet; a stall's backlog
// comes in a burst, which may follow a packet that was already on its way.
function isPartOfBurst({ packets }: HeldBurst, nowMs: number): boolean {
	const [first] = packets;
	const latest = packets[packets.length - 1];
	const isBacklogFollowingFirst =
		nowMs - first.arrivedAtMs < BACKLOG_FOLLOWS_WITHIN_MS;
	return (
		isBacklogFollowingFirst ||
		!isRealTimePace(latest.arrivedAtMs, latest.frameCount, nowMs)
	);
}
