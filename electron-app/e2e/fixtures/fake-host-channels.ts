import type { Request } from "@playwright/test";
import { applyChannelCommand } from "../../src/main/lib/server/channel-command";
import type { ChannelState } from "../../src/main/lib/server/state-types";
import type { ChannelInput } from "../../src/shared/channel-input";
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

type CaptureRequest = {
	channelId: string;
	displayName?: string;
	sourceId?: string;
};

type WindowCaptureRequest = CaptureRequest & {
	windowID: number;
	windowTitle: string;
	ownerPID: number;
	ownerAppName: string;
};

type DeviceCaptureRequest = CaptureRequest & {
	deviceUID: string;
	firstChannel: number;
};

type MicrophoneCaptureRequest = CaptureRequest & {
	deviceUID: string;
	channel?: number;
};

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
			case "/api/host/stop-window":
				return this.stop(request.postDataJSON());
			case "/api/host/start-window":
				return this.startWindow(request.postDataJSON());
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

	private startWindow(body: WindowCaptureRequest) {
		const streamId = `window_${body.windowID}`;
		this.connect(body.channelId, {
			streamId,
			name: `${body.ownerAppName} - ${body.windowTitle}`,
			pid: body.ownerPID,
		});
		return { ok: true, streamId };
	}

	startDevice(body: DeviceCaptureRequest, streamId: string) {
		this.connect(body.channelId, {
			streamId,
			name: body.displayName ?? body.deviceUID,
			pid: 0,
			sourceId: body.sourceId,
			deviceCapture: {
				deviceUID: body.deviceUID,
				firstChannel: body.firstChannel,
			},
		});
		return { streamId };
	}

	startMicrophone(body: MicrophoneCaptureRequest, streamId: string) {
		const channel = body.channel ?? 1;
		this.connect(body.channelId, {
			streamId,
			name: body.displayName ?? body.deviceUID,
			pid: 0,
			sourceId: `microphone:${body.deviceUID}:${channel}`,
			microphone: { deviceUID: body.deviceUID, channel },
		});
		return { streamId };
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
