import { BACKLOG_FOLLOWS_WITHIN_MS } from "../arrival-pace";
import { ChannelMix, type MixSources } from "./channel-mix";

type BacklogWait = {
	awaitedStreamIds: string[];
	sinceMs: number;
	grace: NodeJS.Timeout | null;
};

type ChannelMixerDeps = {
	mixSources: MixSources;
	activeStreamIds(): readonly string[];
	play(samples: Float32Array): void;
};

// A host that stalled reads each input's waiting audio in turn once it runs
// again. Mixing as the first input's arrives would play it alone and leave the
// others' audio behind, so after a quiet spell this mixes once everything
// already waiting is in.
export class ChannelMixer {
	private readonly mix: ChannelMix;
	private wait: BacklogWait | null = null;

	constructor(private readonly deps: ChannelMixerDeps) {
		this.mix = new ChannelMix(deps.mixSources);
	}

	get queuedFloats(): number {
		return this.mix.queuedFloats;
	}

	add(streamId: string, samples: Float32Array, nowMs: number) {
		const awaitedStreamIds = this.mix.isQuiet(nowMs)
			? this.mix.inputsQuietTogether()
			: [];
		this.mix.add(streamId, samples, nowMs);
		if (this.wait) {
			this.checkSooner(this.wait);
			return;
		}
		if (awaitedStreamIds.length > 0) {
			this.wait = { awaitedStreamIds, sinceMs: nowMs, grace: null };
			this.checkOnceSocketIsRead(this.wait);
			return;
		}
		this.playReadyChunks();
	}

	notePlayingElsewhere(streamId: string, heardAtMs: number, nowMs: number) {
		this.mix.notePlayingElsewhere(streamId, heardAtMs, nowMs);
	}

	takeRemaining(streamId: string): Float32Array[] {
		return this.mix.takeRemaining(streamId, performance.now());
	}

	forget(streamId: string) {
		this.mix.forget(streamId);
	}

	keepOnly(streamIds: readonly string[]) {
		this.mix.keepOnly(streamIds);
	}

	stop() {
		if (this.wait?.grace) clearTimeout(this.wait.grace);
		this.wait = null;
	}

	private hasWholeBacklog(wait: BacklogWait): boolean {
		return wait.awaitedStreamIds.every((streamId) =>
			this.mix.hasHeardSince(streamId, wait.sinceMs),
		);
	}

	private checkSooner(wait: BacklogWait) {
		if (!wait.grace || !this.hasWholeBacklog(wait)) return;
		clearTimeout(wait.grace);
		wait.grace = null;
		this.checkOnceSocketIsRead(wait);
	}

	private checkOnceSocketIsRead(wait: BacklogWait) {
		setImmediate(() => {
			if (this.wait !== wait) return;
			if (this.hasWholeBacklog(wait)) {
				this.finishWait();
				return;
			}
			wait.grace ??= setTimeout(
				() => this.finishWait(),
				BACKLOG_FOLLOWS_WITHIN_MS,
			);
		});
	}

	private finishWait() {
		this.stop();
		this.playReadyChunks();
	}

	private playReadyChunks() {
		const streamIds = this.deps.activeStreamIds();
		const next = () => this.mix.nextChunk(streamIds, performance.now());
		for (let chunk = next(); chunk; chunk = next()) this.deps.play(chunk);
	}
}
