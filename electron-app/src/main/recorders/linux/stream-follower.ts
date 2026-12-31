import type { AudioTarget } from "./pipewire";

const SILENT_STREAM_MS = 3000;
const PLAYED_STREAM_PATIENCE_MS = 30_000;

/**
 * Chooses which stream to record as streams come and go.
 *
 * An app can hold several streams, and only some have sound: an idle browser tab
 * keeps a silent one open. Recording only one, try the next when it stays silent.
 */
export class StreamFollower {
	/** The stream being recorded, to notice the app moving to a new one. */
	private current: number | null = null;
	private lastSoundAtMs = Date.now();
	private hasHeardCurrent = false;
	/** The stream sound was last heard on. */
	private played: number | null = null;
	/** Whether that stream has been seen paused since it last played. */
	private playedWasPaused = false;
	/** The app's streams at the last look, to notice the ones it opens. */
	private seen = new Set<number>();

	get serial(): number | null {
		return this.current;
	}

	/**
	 * Once an app has played, a recorder on another of its streams is only looking
	 * for sound. Its silence would bring a paused app back into a mixed channel for
	 * a few seconds at a time, and the other inputs' level would fall and rise with it.
	 */
	get isLookingForSound(): boolean {
		return this.played !== null && this.current !== this.played;
	}

	moveTo(serial: number): void {
		this.current = serial;
		this.lastSoundAtMs = Date.now();
		this.hasHeardCurrent = false;
	}

	leave(): void {
		this.current = null;
	}

	hearSound(): void {
		this.lastSoundAtMs = Date.now();
		this.hasHeardCurrent = true;
		if (this.played === this.current) return;
		this.played = this.current;
		this.playedWasPaused = false;
	}

	next(streams: AudioTarget[]): number | null {
		const opened = this.openedSinceLastLook(streams);
		if (streams.length === 0) return null;
		const resumed = this.resumedStream(streams);
		if (resumed) return resumed.serial;
		const at = streams.findIndex(({ serial }) => serial === this.current);
		// A player that opens a stream per track closes the one that played; the
		// next track is on the stream it opens, not on an idle one it already had.
		const isHearingCurrent = at !== -1 && this.hasHeardCurrent;
		if (opened.length > 0 && !isHearingCurrent) return opened[0].serial;
		if (at === -1) return streams[0].serial;
		if (!this.hasRunOutOfPatience()) return streams[at].serial;
		return streams[(at + 1) % streams.length].serial;
	}

	// A stream that has played may just be between songs, and moving off it loses
	// the start of the next one.
	private hasRunOutOfPatience(): boolean {
		const patienceMs = this.hasHeardCurrent
			? PLAYED_STREAM_PATIENCE_MS
			: SILENT_STREAM_MS;
		return Date.now() - this.lastSoundAtMs >= patienceMs;
	}

	private openedSinceLastLook(streams: AudioTarget[]): AudioTarget[] {
		const opened = streams.filter(({ serial }) => !this.seen.has(serial));
		this.seen = new Set(streams.map(({ serial }) => serial));
		return opened;
	}

	/**
	 * A paused player's stream sends nothing, so after a long pause the capture tries
	 * the app's other streams, and the music would be lost while it does. When the
	 * paused stream plays again, go straight back to it.
	 */
	private resumedStream(streams: AudioTarget[]): AudioTarget | undefined {
		const played = streams.find(({ serial }) => serial === this.played);
		if (!played) return undefined;
		if (played.paused) {
			this.playedWasPaused = true;
			return undefined;
		}
		const hasResumed = this.playedWasPaused;
		this.playedWasPaused = false;
		return hasResumed ? played : undefined;
	}
}
