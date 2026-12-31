import type { Request } from "@playwright/test";
import { applyChannelCommand } from "../../src/main/lib/server/channel-command";
import type { ChannelState } from "../../src/main/lib/server/state-types";
import {
	type ChannelInput,
	microphoneSourceId,
	type StartCaptureBody,
} from "../../src/shared/channel-input";
import { getChannelTheme } from "../../src/shared/channel-themes";

export type FakeChannel = {
	id: string;
	name: string;
	color?: string;
	theme?: string | null;
	inputs: string[];
	streamIds: string[];
	inputDetails: ChannelInput[];
};

type SeedChannel = Pick<FakeChannel, "id" | "name"> & Partial<FakeChannel>;

type FakeHostOptions = {
	listenerCounts?: Record<string, number>;
	onChange?: () => void;
};

function seed(channel: SeedChannel): FakeChannel {
	return {
		inputs: [],
		streamIds: [],
		inputDetails: [],
		...channel,
	};
}

function toFakeChannel(channel: Omit<ChannelState, "clients">): FakeChannel {
	return {
		id: channel.id,
		name: channel.name,
		color: getChannelTheme(channel.theme)?.ink ?? channel.color,
		theme: channel.theme,
		inputs: channel.inputs,
		streamIds: channel.streamIds,
		inputDetails: channel.inputDetails ?? [],
	};
}

function startedInput({
	source,
	sourceId,
	displayName,
}: StartCaptureBody): ChannelInput {
	if (source.kind === "window")
		return {
			streamId: `window_${source.windowID}`,
			name: `${source.ownerAppName} - ${source.title}`,
			pid: source.ownerPID,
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
	private channels: FakeChannel[];
	private readonly listenerCounts: Record<string, number>;
	private readonly onChange: () => void;
	listenerCount = 0;

	constructor(initial: SeedChannel[] = [], options: FakeHostOptions = {}) {
		this.channels = initial.map(seed);
		this.listenerCounts = options.listenerCounts ?? {};
		this.onChange = options.onChange ?? (() => {});
	}

	list(): FakeChannel[] {
		return this.channels;
	}

	keepOnly(count: number) {
		this.replace(this.channels.slice(0, count));
	}

	snapshot() {
		return {
			listenerCount: this.listenerCount,
			channels: this.channels.map((channel) => ({
				...channel,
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
		const current = new Map<string, ChannelState>(
			this.channels.map((channel) => [
				channel.id,
				{ ...channel, clients: new Set() },
			]),
		);
		this.replace(applyChannelCommand(current, body).map(toFakeChannel));
		return { ok: true, ...this.snapshot() };
	}

	private startCapture(body: StartCaptureBody) {
		const input = startedInput(body);
		this.connect(body.channelId, input);
		return { streamId: input.streamId };
	}

	private stop(body: { channelId?: string; streamId: string }) {
		this.update(
			(channel) => !body.channelId || channel.id === body.channelId,
			(channel) => {
				const inputDetails = channel.inputDetails.filter(
					(input) => input.streamId !== body.streamId,
				);
				return {
					...channel,
					streamIds: channel.streamIds.filter((id) => id !== body.streamId),
					inputDetails,
					inputs: inputDetails.map((input) => input.name),
				};
			},
		);
		return { ok: true };
	}

	private connect(channelId: string, input: ChannelInput) {
		this.update(
			(channel) => channel.id === channelId,
			(channel) => {
				const inputDetails = [
					...channel.inputDetails.filter(
						(existing) => existing.streamId !== input.streamId,
					),
					input,
				];
				const streamIds = channel.streamIds.includes(input.streamId)
					? channel.streamIds
					: [...channel.streamIds, input.streamId];
				return {
					...channel,
					streamIds,
					inputDetails,
					inputs: inputDetails.map((detail) => detail.name),
				};
			},
		);
	}

	private update(
		matches: (channel: FakeChannel) => boolean,
		change: (channel: FakeChannel) => FakeChannel,
	) {
		this.replace(
			this.channels.map((channel) =>
				matches(channel) ? change(channel) : channel,
			),
		);
	}

	private replace(channels: FakeChannel[]) {
		this.channels = channels;
		this.onChange();
	}
}
