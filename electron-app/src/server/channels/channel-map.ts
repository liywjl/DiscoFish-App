import type { ChannelState } from "../server-state";

const NO_CHANNELS: readonly ChannelState[] = [];

export class ChannelMap extends Map<string, ChannelState> {
	revision = 0;

	override set(channelId: string, channel: ChannelState): this {
		this.markInputsChanged();
		return super.set(channelId, channel);
	}

	override delete(channelId: string): boolean {
		this.markInputsChanged();
		return super.delete(channelId);
	}

	override clear(): void {
		this.markInputsChanged();
		super.clear();
	}

	markInputsChanged() {
		this.revision++;
	}
}

export class StreamChannelIndex {
	private indexedChannels: ChannelMap | null = null;
	private indexedRevision = -1;
	private channelsByStream = new Map<string, ChannelState[]>();

	constructor(private readonly currentChannels: () => ChannelMap) {}

	channelsFor(streamId: string): readonly ChannelState[] {
		this.refresh();
		return this.channelsByStream.get(streamId) ?? NO_CHANNELS;
	}

	find(channelId: string): ChannelState | undefined {
		return this.currentChannels().get(channelId);
	}

	private refresh() {
		const channels = this.currentChannels();
		const isCurrent =
			channels === this.indexedChannels &&
			channels.revision === this.indexedRevision;
		if (isCurrent) return;
		this.channelsByStream = indexChannelsByStream(channels);
		this.indexedChannels = channels;
		this.indexedRevision = channels.revision;
	}
}

function indexChannelsByStream(channels: ChannelMap) {
	const index = new Map<string, ChannelState[]>();
	for (const channel of channels.values()) {
		for (const streamId of new Set(channel.streamIds)) {
			const routed = index.get(streamId) ?? [];
			routed.push(channel);
			index.set(streamId, routed);
		}
	}
	return index;
}
