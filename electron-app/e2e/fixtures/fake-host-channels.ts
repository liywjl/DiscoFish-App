import type { Request } from "@playwright/test";
import { applyChannelCommand } from "../../src/server/channels/channel-command";
import {
	removeInput,
	saveInput,
} from "../../src/server/channels/channel-inputs";
import { describeForHost } from "../../src/server/channels/channel-list";
import type { ChannelState } from "../../src/server/server-state";
import {
	type ChannelInput,
	microphoneSourceId,
	type StartCaptureBody,
} from "../../src/shared/channel-input";

type SeedChannel = Pick<ChannelState, "id" | "name"> & Partial<ChannelState>;

type FakeHostOptions = {
	listenerCounts?: Record<string, number>;
	onChange?: () => void;
};

function seed(channel: SeedChannel): ChannelState {
	return { theme: "disco", inputs: [], clients: new Set(), ...channel };
}

function startedInput({
	source,
	sourceId,
	displayName,
}: StartCaptureBody): ChannelInput {
	if (source.kind === "app")
		return {
			streamId: `app_${source.id}`,
			name: `${source.appName} - ${source.title}`,
			pid: source.appPid,
			source,
		};
	const name = displayName ?? source.deviceUID;
	if (source.kind === "microphone")
		return {
			streamId: `microphone_${source.deviceUID}_${source.channel}`,
			sourceId: microphoneSourceId(source.deviceUID, source.channel),
			name,
			pid: 0,
			source,
		};
	return {
		streamId: `device_${source.deviceUID}_${source.firstChannel}`,
		sourceId,
		name,
		pid: 0,
		source,
	};
}

export class FakeHostChannels {
	private readonly channels: Map<string, ChannelState>;
	private readonly listenerCounts: Record<string, number>;
	private readonly onChange: () => void;
	listenerCount = 0;

	constructor(initial: SeedChannel[] = [], options: FakeHostOptions = {}) {
		this.channels = new Map(
			initial.map((channel) => [channel.id, seed(channel)]),
		);
		this.listenerCounts = options.listenerCounts ?? {};
		this.onChange = options.onChange ?? (() => {});
	}

	list(): ChannelState[] {
		return [...this.channels.values()];
	}

	keepOnly(count: number) {
		for (const { id } of this.list().slice(count)) this.channels.delete(id);
		this.onChange();
	}

	snapshot() {
		return {
			listenerCount: this.listenerCount,
			channels: this.list().map((channel) => ({
				...describeForHost(channel),
				listenerCount: this.listenerCounts[channel.id] ?? 0,
			})),
		};
	}

	handle(path: string, request: Request): unknown {
		switch (path) {
			case "/api/host/channels":
				return this.snapshot();
			case "/api/host/channel-command":
				return this.command(request.postDataJSON());
			case "/api/host/stop":
				return this.stop(request.postDataJSON());
			case "/api/host/start-capture":
				return this.startCapture(request.postDataJSON());
			default:
				return undefined;
		}
	}

	private command(body: unknown) {
		applyChannelCommand(this.channels, body);
		this.onChange();
		return { ok: true, ...this.snapshot() };
	}

	private startCapture(body: StartCaptureBody) {
		const input = startedInput(body);
		const channel = this.channels.get(body.channelId);
		if (channel) saveInput(channel, input);
		this.onChange();
		return { streamId: input.streamId };
	}

	private stop({
		channelId,
		streamId,
	}: {
		channelId?: string;
		streamId: string;
	}) {
		for (const channel of this.list()) {
			if (!channelId || channel.id === channelId)
				removeInput(channel, streamId);
		}
		this.onChange();
		return { ok: true };
	}
}
